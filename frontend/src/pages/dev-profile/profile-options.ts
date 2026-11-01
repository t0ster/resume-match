import type { Profile } from "@repo/backend/profile/schema"

const countryNames = new Intl.DisplayNames(["en"], { type: "region" })

/** ISO country options shown by their English names, sorted for the preferences form. */
export const countryOptions =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
    .split(" ")
    .map((code) => ({ code, name: countryNames.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"))

/** Work arrangements a person can select in their preferences; multiple choices are allowed. */
export const workArrangementOptions = [
  { value: "telecommute", label: "Remote", description: "Work remotely" },
  { value: "hybrid", label: "Hybrid", description: "A mix of home and office" },
  { value: "onsite", label: "Onsite", description: "Work from an office" },
] as const

/** Label of a resume's processing status. */
export const resumeStatusLabel = {
  processing: "Getting ready",
  ready: "Ready",
  failed: "Failed",
} as const

/** Employment types accepted by the profile contract. */
export const employmentTypeOptions = [
  { value: "full_time", label: "Full-time" },
  { value: "part_time", label: "Part-time" },
  { value: "contractor", label: "Contract" },
  { value: "temporary", label: "Temporary" },
  { value: "intern", label: "Internship" },
  { value: "volunteer", label: "Volunteer" },
  { value: "per_diem", label: "Per diem" },
  { value: "other", label: "Other" },
] satisfies { value: Profile["employmentTypes"][number]; label: string }[]

const languageNames = new Intl.DisplayNames(["en"], { type: "language" })

/** ISO 639-1 languages, shown by their English names. */
export const languageOptions =
  "af ak am an ar as ay az be bg bh bm bn br bs ca co cs cy da de dv ee el en eo es et eu fa fi fo fr fy ga gd gl gn gu ha he hi hr ht hu hy ia id ig is it ja jv ka kk km kn ko ku ky la lb lg ln lo lt lv mg mi mk ml mn mr ms mt my nb ne nl nn no ny oc om or pa pi pl ps pt qu rm ro ru rw sa sd si sk sl sm sn so sq sr st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ug uk ur uz vi wa wo xh yi yo zh zu"
    .split(" ")
    .map((code) => ({ code, name: languageNames.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"))

/** Language proficiency values supported by the profile. */
export const languageLevelOptions = [
  "a1",
  "a2",
  "b1",
  "b2",
  "c1",
  "c2",
  "native",
] as const satisfies readonly Profile["languages"][string][]
