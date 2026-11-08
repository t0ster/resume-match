/** Template A: Technical Skills right after the summary. */
import type { FilledTemplate } from "../../schema";
import {
  EarlierExperienceSection,
  EducationSection,
  ExperienceSection,
  hasLanguages,
  LanguagesSection,
  ResumePage,
  SkillsSection,
} from "./parts";

export function TemplateA({ data }: { readonly data: FilledTemplate }) {
  return (
    <ResumePage data={data}>
      <SkillsSection data={data} />
      <ExperienceSection data={data} />
      <EarlierExperienceSection data={data} />
      <EducationSection data={data} last={!hasLanguages(data)} />
      <LanguagesSection data={data} last />
    </ResumePage>
  );
}
