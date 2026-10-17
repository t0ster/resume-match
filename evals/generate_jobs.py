"""Generate synthetic job postings in three steps:

1. DeepEval's Synthesizer writes N distinct one-line job briefs in one call, then evolves each
   one ("In-Breadth": a rarer job in the same field; "Concretizing": more specific).
2. Each brief becomes a structured spec: the answer key that `structured-job` should later
   extract, and that synthetic resumes will be built against.
3. Each spec is rendered as a Markdown posting, saved to data/synthetic/jobs/<category>/<uuid>/.

    uv run generate_jobs.py --category engineering-technology --count 3
"""

import argparse
import asyncio
import json
import random
import uuid
from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Literal, cast

from deepeval.dataset.golden import Golden
from deepeval.synthesizer.config import EvolutionConfig, StylingConfig
from deepeval.synthesizer.synthesizer import Synthesizer
from deepeval.synthesizer.types import Evolution
from pydantic import BaseModel, Field

from lib.gateway import REPO_ROOT, GatewayModel

CATEGORIES = sorted(
    p.name for p in (REPO_ROOT / "data/corpus/resume-markdown").iterdir() if p.is_dir()
)
OUTPUT_DIR = REPO_ROOT / "data/synthetic/jobs"


class Criterion(BaseModel):
    description: str = Field(
        description='One specific requirement, e.g. "4+ years of Python".'
    )
    importance: Literal["required", "preferred"]


# Vocabularies match `JobMetadata` (src/packages/structured-job/index.ts) and
# `DjinniJobFrontmatter` (src/packages/crawler/lib/djinni.ts), so synthetic and crawled jobs
# share one front matter shape.
EmploymentType = Literal[
    "FULL_TIME",
    "PART_TIME",
    "CONTRACTOR",
    "TEMPORARY",
    "INTERN",
    "VOLUNTEER",
    "PER_DIEM",
    "OTHER",
]
LocationType = Literal["TELECOMMUTE", "ONSITE", "HYBRID"]
LanguageLevel = Literal["A1", "A2", "B1", "B2", "C1", "C2", "NATIVE"]
CompanyType = Literal[
    "PRODUCT",
    "OUTSOURCE",
    "OUTSTAFF",
    "MIXED",
    "STARTUP",
    "AGENCY",
    "IN_HOUSE",
    "PUBLIC_SECTOR",
]


class Office(BaseModel):
    country: str = Field(description="ISO 3166-1 alpha-2 code, e.g. UA.")
    cities: list[str]


class LanguageRequirement(BaseModel):
    # Strict structured output has no free-form maps, so languages come as a list.
    code: str = Field(description="ISO 639-1 code, e.g. en.")
    level: LanguageLevel


class JobMetadata(BaseModel):
    employmentType: EmploymentType
    locationTypes: list[LocationType]
    candidateCountries: list[str] = Field(
        description='ISO 3166-1 alpha-2 codes, or "EUROPE", "EU", "WORLDWIDE".'
    )
    offices: list[Office]
    languages: list[LanguageRequirement]
    experienceMonths: int | None = Field(
        description="Required overall experience, if stated."
    )
    specializations: list[str] = Field(
        description='Job specializations, most specific first, e.g. ["Embedded", "C++"].'
    )
    companyType: CompanyType
    industry: str = Field(description='Lowercase industry, e.g. "fintech", "medtech".')


class JobSpec(BaseModel):
    title: str
    company: str
    seniority: Literal["junior", "middle", "senior", "lead"]
    metadata: JobMetadata
    criteria: list[Criterion]


SPEC_INSTRUCTIONS = """Invent one realistic job opening that matches the given brief.
Use a fictional company. List the requested number of criteria a resume could show the
candidate meets or not: experience (with durations), skills, domain knowledge, languages,
education, credentials, work conditions. Each criterion is one requirement; never combine two
in one. Mark the requested number as "preferred"; the rest "required".
Avoid listing only easy keyword skills: include at least one duration, one credential or
education requirement, and one work condition (location, schedule, travel, or language).
metadata summarizes the same job as structured fields; it must agree with the criteria
(work arrangement, countries, languages, overall experience) and add nothing they contradict."""

POSTING_INSTRUCTIONS = """Write the Markdown body of a job posting from the given spec.
Write like a real posting: a short company intro, responsibilities, requirements, a
nice-to-have section, and benefits. Every criterion must be stated, keeping its quantities
and levels; "preferred" criteria must read as optional (nice to have, a plus).
Do not add requirements beyond the spec. Paraphrase criteria naturally rather than copying
them verbatim. Start with a level-1 heading of the title. Return only the Markdown."""


def brief_synthesizer(model: GatewayModel, category: str) -> Synthesizer:
    return Synthesizer(
        model=model,
        styling_config=StylingConfig(
            scenario=(
                f"Employers in the '{category}' field opening job vacancies. Vacancies differ "
                "in specialty, seniority, employer type and size, country, and work arrangement."
            ),
            task="Extract requirements from job postings and match them against resumes.",
            input_format=(
                "One sentence: <seniority> <role> at <employer type and size> in <city, "
                "country>; <work arrangement>; <2-3 key requirements>."
            ),
        ),
        evolution_config=EvolutionConfig(
            num_evolutions=1,
            evolutions={Evolution.IN_BREADTH: 0.5, Evolution.CONCRETIZING: 0.5},
        ),
    )


async def write_job(
    model: GatewayModel, category: str, brief: str, evolutions: list[str]
) -> str:
    # Code picks the counts: left to the model, every spec gets the same number of criteria.
    criteria_count = random.randint(5, 9)
    preferred_count = random.randint(1, min(3, criteria_count - 2))
    prompt = (
        f"{brief}\n\nList exactly {criteria_count} criteria, "
        f"exactly {preferred_count} of them preferred."
    )
    spec = await model.a_generate(prompt, JobSpec, instructions=SPEC_INSTRUCTIONS)
    actual_preferred = sum(c.importance == "preferred" for c in spec.criteria)
    if len(spec.criteria) != criteria_count or actual_preferred != preferred_count:
        raise ValueError(
            f"Spec has {len(spec.criteria)} criteria ({actual_preferred} preferred), requested {criteria_count} ({preferred_count} preferred), for brief: {brief}"
        )
    posting = await model.a_generate(
        # Metadata goes to the front matter, not the posting body.
        spec.model_dump_json(indent=2, exclude={"metadata"}),
        instructions=POSTING_INSTRUCTIONS,
    )
    job_uuid = str(uuid.uuid4())
    job_dir = OUTPUT_DIR / category / job_uuid
    job_dir.mkdir(parents=True)
    header = frontmatter(f"synthetic:{job_uuid}", spec, category, brief, evolutions)
    _ = (job_dir / "job.md").write_text(yaml_header(header) + posting.strip() + "\n")
    _ = (job_dir / "spec.json").write_text(spec.model_dump_json(indent=2) + "\n")
    return str(job_dir)


def frontmatter(
    job_id: str, spec: JobSpec, category: str, brief: str, evolutions: list[str]
) -> dict[str, object]:
    """Djinni-shaped front matter (same keys and order), plus synthetic provenance fields."""
    metadata = spec.metadata
    generated_at = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    fields: dict[str, object] = {
        "id": job_id,
        "source": "synthetic",
        # Synthetic jobs have no posting page; a placeholder satisfies the required `url`.
        "url": f"https://example.com/jobs/{job_id.removeprefix('synthetic:')}",
        "title": spec.title,
        "company": spec.company,
        "employmentType": metadata.employmentType,
        "locationTypes": metadata.locationTypes,
        "candidateCountries": metadata.candidateCountries,
        "offices": [office.model_dump() for office in metadata.offices],
        "languages": {lang.code: lang.level for lang in metadata.languages},
        "experienceMonths": metadata.experienceMonths,
        "specializations": metadata.specializations,
        "companyType": metadata.companyType,
        # Djinni's `category` is the first specialization, not the resume corpus category.
        "category": metadata.specializations[0] if metadata.specializations else None,
        "industry": metadata.industry,
        "datePosted": generated_at,
        # Synthetic jobs are never fetched; generation time stands in for the required field.
        "lastFetchedAt": generated_at,
        "corpusCategory": category,
        "brief": brief,
        "evolutions": evolutions,
    }
    # Like the Djinni crawler, omit absent fields rather than writing nulls or empty lists.
    return {key: value for key, value in fields.items() if value not in (None, [], {})}


def yaml_header(fields: Mapping[str, object]) -> str:
    # JSON values are valid YAML flow scalars and sequences, so they need no further escaping.
    lines = [
        f"{key}: {json.dumps(value, ensure_ascii=False)}"
        for key, value in fields.items()
    ]
    return "---\n" + "\n".join(lines) + "\n---\n\n"


def evolutions_used(golden: Golden) -> list[str]:
    # DeepEval types metadata as an unparameterized Dict; the Synthesizer stores a list of names.
    metadata = cast(Mapping[str, object], golden.additional_metadata or {})
    evolutions = metadata.get("evolutions")
    return (
        [str(e) for e in cast(list[object], evolutions)]
        if isinstance(evolutions, list)
        else []
    )


async def generate(category: str, count: int) -> None:
    model = GatewayModel()
    goldens = await brief_synthesizer(model, category).a_generate_goldens_from_scratch(
        num_goldens=count
    )
    if len(goldens) != count:
        print(f"Synthesizer returned {len(goldens)} briefs, requested {count}")
    job_dirs = await asyncio.gather(
        *(
            write_job(
                model,
                category,
                golden.input,
                evolutions_used(golden),
            )
            for golden in goldens
        )
    )
    print("\n".join(job_dirs))


class Args(argparse.Namespace):
    category: str = ""
    count: int = 1


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    _ = parser.add_argument("--category", required=True, choices=CATEGORIES)
    _ = parser.add_argument("--count", type=int, default=1)
    args = parser.parse_args(namespace=Args())
    asyncio.run(generate(args.category, args.count))


if __name__ == "__main__":
    main()
