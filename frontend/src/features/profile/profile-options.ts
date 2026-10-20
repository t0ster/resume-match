const countryNames = new Intl.DisplayNames(["en"], { type: "region" })

/** ISO country options shown by their English names, sorted for the resume form. */
export const resumeCountryOptions =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
    .split(" ")
    .map((code) => ({ code, name: countryNames.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"))

/** Work arrangements a person can select for a resume; multiple choices are allowed. */
export const resumeWorkArrangements = [
  { value: "telecommute", label: "Remote", description: "Work from anywhere" },
  { value: "hybrid", label: "Hybrid", description: "A mix of home and office" },
  { value: "onsite", label: "Onsite", description: "Work from an office" },
] as const

/** English country name of an ISO code; a placeholder when the resume has none. */
export function resumeCountryName(code: string | undefined) {
  if (!code) return "Country not set"
  return (
    resumeCountryOptions.find((country) => country.code === code)?.name ?? code
  )
}

/** Labels of the selected work arrangements, in option order. */
export function resumeWorkArrangementLabels(
  locationTypes: ReadonlyArray<string> | undefined
) {
  return resumeWorkArrangements
    .filter((option) => locationTypes?.includes(option.value))
    .map((option) => option.label)
    .join(", ")
}

/** Label of a resume's processing status. */
export const resumeStatusLabel = {
  processing: "Processing",
  ready: "Ready",
} as const
