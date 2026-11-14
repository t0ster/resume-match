import { DateTime, Option, Result } from "effect";

import { parseOffsetDateTime } from "#lib/dates";
import type { MarkdownWithMeta } from "#lib/markdown";
import type { BuiltinJobMeta } from "#packages/job-scraper/builtin.schema";
import type { Job, jobSchema } from "#packages/structured-job/schema";

const lower = <T extends string>(value: T) => value.toLowerCase() as Lowercase<T>;

/** The header's work arrangement labels, e.g. "Remote or Hybrid" lists two. */
const locationTypes: Record<string, Job["locationTypes"][number]> = {
  Remote: "telecommute",
  Hybrid: "hybrid",
  "In-Office": "onsite",
};

/** ISO 3166-1 alpha-3 → alpha-2, as concatenated pairs, e.g. "ESPES"; plus user-assigned Kosovo. */
const alpha2ByAlpha3 = new Map(
  (
    "AFGAF ALAAX ALBAL DZADZ ASMAS ANDAD AGOAO AIAAI ATAAQ ATGAG ARGAR ARMAM ABWAW AUSAU " +
    "AUTAT AZEAZ BHSBS BHRBH BGDBD BRBBB BLRBY BELBE BLZBZ BENBJ BMUBM BTNBT BOLBO BESBQ BIHBA " +
    "BWABW BVTBV BRABR IOTIO BRNBN BGRBG BFABF BDIBI CPVCV KHMKH CMRCM CANCA CYMKY CAFCF TCDTD " +
    "CHLCL CHNCN CXRCX CCKCC COLCO COMKM COGCG CODCD COKCK CRICR CIVCI HRVHR CUBCU CUWCW CYPCY " +
    "CZECZ DNKDK DJIDJ DMADM DOMDO ECUEC EGYEG SLVSV GNQGQ ERIER ESTEE SWZSZ ETHET FLKFK FROFO " +
    "FJIFJ FINFI FRAFR GUFGF PYFPF ATFTF GABGA GMBGM GEOGE DEUDE GHAGH GIBGI GRCGR GRLGL GRDGD " +
    "GLPGP GUMGU GTMGT GGYGG GINGN GNBGW GUYGY HTIHT HMDHM VATVA HNDHN HKGHK HUNHU ISLIS INDIN " +
    "IDNID IRNIR IRQIQ IRLIE IMNIM ISRIL ITAIT JAMJM JPNJP JEYJE JORJO KAZKZ KENKE KIRKI PRKKP " +
    "KORKR KWTKW KGZKG LAOLA LVALV LBNLB LSOLS LBRLR LBYLY LIELI LTULT LUXLU MACMO MDGMG MWIMW " +
    "MYSMY MDVMV MLIML MLTMT MHLMH MTQMQ MRTMR MUSMU MYTYT MEXMX FSMFM MDAMD MCOMC MNGMN MNEME " +
    "MSRMS MARMA MOZMZ MMRMM NAMNA NRUNR NPLNP NLDNL NCLNC NZLNZ NICNI NERNE NGANG NIUNU NFKNF " +
    "MKDMK MNPMP NORNO OMNOM PAKPK PLWPW PSEPS PANPA PNGPG PRYPY PERPE PHLPH PCNPN POLPL PRTPT " +
    "PRIPR QATQA REURE ROURO RUSRU RWARW BLMBL SHNSH KNAKN LCALC MAFMF SPMPM VCTVC WSMWS SMRSM " +
    "STPST SAUSA SENSN SRBRS SYCSC SLESL SGPSG SXMSX SVKSK SVNSI SLBSB SOMSO ZAFZA SGSGS SSDSS " +
    "ESPES LKALK SDNSD SURSR SJMSJ SWESE CHECH SYRSY TWNTW TJKTJ TZATZ THATH TLSTL TGOTG TKLTK " +
    "TONTO TTOTT TUNTN TURTR TKMTM TCATC TUVTV UGAUG UKRUA AREAE GBRGB USAUS UMIUM URYUY UZBUZ " +
    "VUTVU VENVE VNMVN VGBVG VIRVI WLFWF ESHEH YEMYE ZMBZM ZWEZW XKXXK"
  )
    .split(" ")
    .map((pair): [string, string] => [pair.slice(0, 3), pair.slice(3)]),
);

/** A field outside the job vocabulary; becomes `JobConversionFailed` with this message. */
class Unconvertible extends Error {}

/**
 * Built In's non-ISO location codes: "EUR" is its code for the European Union (the page header
 * shows "European Union"), not the euro.
 */
const regionByBuiltinCode = new Map([["EUR", "EU"]]);

/**
 * Converts raw Built In metadata and Markdown to an encoded job with its offline state; the caller
 * decodes it with `jobSchema`. Fails with the reason a field does not convert.
 */
export function documentToJob({
  markdown,
  metadata,
}: MarkdownWithMeta<BuiltinJobMeta>): Result.Result<typeof jobSchema.Encoded, string> {
  const posting = metadata.jobPosting;
  try {
    const salary = posting.baseSalary;
    const requirements = [posting.applicantLocationRequirements ?? []].flat();
    const alpha3s =
      requirements.length > 0
        ? requirements.map((requirement) => requirement.name)
        : [posting.jobLocation ?? []]
            .flat()
            .flatMap((location) => location.address?.addressCountry ?? []);
    const expired =
      posting.validThrough !== undefined &&
      DateTime.isLessThanOrEqualTo(
        // Parsed like the schema validates it, offsets such as "+00" included.
        Option.getOrThrow(parseOffsetDateTime(posting.validThrough)),
        metadata.lastFetchedAt,
      );
    return Result.succeed({
      id: metadata.id,
      title: metadata.title,
      company: metadata.company,
      url: metadata.url,
      datePosted: `${posting.datePosted}T00:00:00.000Z`,
      lastFetchedAt: DateTime.formatIso(metadata.lastFetchedAt),
      offline: metadata.offline || expired,
      markdown,
      // Built In mislabels some annual salaries as hourly (e.g. 39400–50240 "HOUR").
      salary:
        salary && !(salary.value.unitText === "HOUR" && salary.value.maxValue > 1000)
          ? [
              {
                min: salary.value.minValue,
                max: salary.value.maxValue,
                currency: salary.currency,
                period: lower(salary.value.unitText),
              },
            ]
          : null,
      employmentType: posting.employmentType ? lower(posting.employmentType) : null,
      locationTypes: (metadata.header.arrangement?.split(" or ") ?? []).map((label) => {
        if (!Object.hasOwn(locationTypes, label)) {
          throw new Unconvertible(`header.arrangement: unknown work arrangement "${label}"`);
        }
        return locationTypes[label]!;
      }),
      candidateCountries: [...new Set(alpha3s.map(countryCode))],
    });
  } catch (error) {
    if (error instanceof Unconvertible) return Result.fail(error.message);
    throw error;
  }
}

function countryCode(alpha3: string): string {
  const code = regionByBuiltinCode.get(alpha3) ?? alpha2ByAlpha3.get(alpha3);
  if (!code) throw new Unconvertible(`jobPosting: unknown ISO 3166-1 alpha-3 country "${alpha3}"`);
  return code;
}
