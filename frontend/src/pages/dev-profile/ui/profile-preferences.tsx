import { useState } from "react"
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { useHydrated } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import type { Profile, ProfilePatch } from "@repo/backend/profile/schema"
import { Button } from "#components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "#components/ui/card"
import { Checkbox } from "#components/ui/checkbox"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "#components/ui/combobox"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "#components/ui/field"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import { updateProfile } from "#pages/dev-profile/api/profile.functions.ts"
import { profileQueryOptions } from "#pages/dev-profile/api/profile.queries.ts"
import {
  countryOptions,
  employmentTypeOptions,
  languageOptions,
  languageLevelOptions,
  workArrangementOptions,
} from "#pages/dev-profile/profile-options.ts"

type CountryOption = (typeof countryOptions)[number]

/** Shared candidate facts and work preferences; saving sends only the changed fields. */
export function ProfilePreferences() {
  const { data: profile } = useSuspenseQuery(profileQueryOptions)
  const queryClient = useQueryClient()
  const hydrated = useHydrated()
  const save = useServerFn(updateProfile)
  const [draft, setDraft] = useState<Profile>()
  const current = draft ?? profile
  const country =
    countryOptions.find((option) => option.code === current.country) ?? null
  const { locationTypes, employmentTypes, languages } = current
  const mutation = useMutation({
    mutationFn: (data: ProfilePatch) => save({ data }),
    onSuccess: async (saved) => {
      await queryClient.cancelQueries({
        queryKey: profileQueryOptions.queryKey,
      })
      queryClient.setQueryData(profileQueryOptions.queryKey, saved)
      setDraft(undefined)
    },
  })
  const patch: ProfilePatch = {
    ...(current.country !== profile.country && { country: current.country }),
    ...(employmentTypeOptions.some(
      ({ value }) =>
        employmentTypes.includes(value) !==
        profile.employmentTypes.includes(value)
    ) && { employmentTypes }),
    ...(workArrangementOptions.some(
      ({ value }) =>
        locationTypes.includes(value) !== profile.locationTypes.includes(value)
    ) && { locationTypes }),
    ...((Object.keys(languages).length !==
      Object.keys(profile.languages).length ||
      Object.entries(languages).some(
        ([code, level]) => profile.languages[code] !== level
      )) && { languages }),
  }
  const dirty = Object.keys(patch).length > 0
  const edit = (changes: Partial<Profile>) => {
    setDraft({ ...current, ...changes })
    mutation.reset()
  }
  const nextLanguage = languageOptions.find(({ code }) => !(code in languages))
  const inactive = !hydrated || mutation.isPending

  return (
    <form
      noValidate
      aria-busy={mutation.isPending}
      onSubmit={(event) => {
        event.preventDefault()
        if (!inactive && dirty) mutation.mutate(patch)
      }}
    >
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Work preferences</h2>
          </CardTitle>
          <CardDescription>
            Where you live and how you want to work; used for all your resumes.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel id="profile-country-label" htmlFor="profile-country">
                Country of residence
              </FieldLabel>
              <Combobox
                modal={false}
                items={countryOptions}
                value={country}
                onValueChange={(value) => {
                  edit({ country: value?.code ?? null })
                }}
                itemToStringLabel={(item) => item.name}
                itemToStringValue={(item) => item.code}
                name="country"
                disabled={inactive}
              >
                <ComboboxInput
                  id="profile-country"
                  aria-labelledby="profile-country-label"
                  placeholder="Search countries…"
                  aria-describedby="profile-country-hint"
                  className="w-full"
                  showClear
                />
                <ComboboxContent
                  role="region"
                  aria-label="Country search results"
                >
                  <ComboboxEmpty className="text-foreground/75">
                    No countries found.
                  </ComboboxEmpty>
                  <ComboboxList aria-label="Countries">
                    {(item: CountryOption) => (
                      <ComboboxItem key={item.code} value={item}>
                        {item.name}
                      </ComboboxItem>
                    )}
                  </ComboboxList>
                </ComboboxContent>
              </Combobox>
              <FieldDescription id="profile-country-hint">
                Where you currently live, not your nationality.
              </FieldDescription>
            </Field>
            <FieldSet aria-describedby="profile-arrangements-hint">
              <FieldLegend>How would you like to work?</FieldLegend>
              <FieldDescription id="profile-arrangements-hint">
                Select all arrangements you would consider.
              </FieldDescription>
              <FieldGroup className="grid gap-3 sm:grid-cols-3">
                {workArrangementOptions.map((arrangement) => (
                  <FieldLabel
                    key={arrangement.value}
                    htmlFor={`profile-arrangement-${arrangement.value}`}
                  >
                    <Field orientation="horizontal">
                      <Checkbox
                        id={`profile-arrangement-${arrangement.value}`}
                        aria-labelledby={`profile-arrangement-${arrangement.value}-title`}
                        aria-describedby={`profile-arrangement-${arrangement.value}-description`}
                        name="workArrangement"
                        value={arrangement.value}
                        checked={locationTypes.includes(arrangement.value)}
                        disabled={inactive}
                        onCheckedChange={(checked) => {
                          edit({
                            locationTypes: checked
                              ? [...locationTypes, arrangement.value]
                              : locationTypes.filter(
                                  (value) => value !== arrangement.value
                                ),
                          })
                        }}
                      />
                      <FieldContent>
                        <FieldTitle
                          id={`profile-arrangement-${arrangement.value}-title`}
                        >
                          {arrangement.label}
                        </FieldTitle>
                        <FieldDescription
                          id={`profile-arrangement-${arrangement.value}-description`}
                          className="text-xs text-foreground/75"
                        >
                          {arrangement.description}
                        </FieldDescription>
                      </FieldContent>
                    </Field>
                  </FieldLabel>
                ))}
              </FieldGroup>
            </FieldSet>
            <FieldSet aria-describedby="profile-employment-hint">
              <FieldLegend>Employment types</FieldLegend>
              <FieldDescription id="profile-employment-hint">
                Select all employment types you would consider.
              </FieldDescription>
              <FieldGroup className="grid gap-3 sm:grid-cols-3">
                {employmentTypeOptions.map(({ value, label }) => (
                  <Field key={value} orientation="horizontal">
                    <Checkbox
                      id={`profile-employment-${value}`}
                      aria-labelledby={`profile-employment-${value}-label`}
                      aria-describedby="profile-employment-hint"
                      disabled={inactive}
                      checked={employmentTypes.includes(value)}
                      onCheckedChange={(checked) =>
                        edit({
                          employmentTypes: checked
                            ? [...employmentTypes, value]
                            : employmentTypes.filter((type) => type !== value),
                        })
                      }
                    />
                    <FieldLabel
                      id={`profile-employment-${value}-label`}
                      htmlFor={`profile-employment-${value}`}
                    >
                      {label}
                    </FieldLabel>
                  </Field>
                ))}
              </FieldGroup>
            </FieldSet>
            <FieldSet aria-describedby="profile-languages-hint">
              <FieldLegend>Languages</FieldLegend>
              <FieldDescription id="profile-languages-hint">
                Add each language once and select your proficiency (CEFR or
                native).
              </FieldDescription>
              {Object.entries(languages).map(([code, level]) => (
                <div key={code} className="flex flex-wrap items-end gap-3">
                  <Field className="min-w-48 flex-1">
                    <FieldLabel htmlFor={`profile-language-${code}`}>
                      Language
                    </FieldLabel>
                    <Combobox
                      modal={false}
                      items={languageOptions.filter(
                        (option) =>
                          option.code === code || !(option.code in languages)
                      )}
                      value={
                        languageOptions.find(
                          (option) => option.code === code
                        ) ?? { code, name: code }
                      }
                      itemToStringLabel={(item) => item.name}
                      itemToStringValue={(item) => item.code}
                      disabled={inactive}
                      onValueChange={(value) => {
                        if (
                          !value ||
                          value.code === code ||
                          value.code in languages
                        )
                          return
                        const updated = { ...languages }
                        delete updated[code]
                        updated[value.code] = level
                        edit({ languages: updated })
                      }}
                    >
                      <ComboboxInput
                        id={`profile-language-${code}`}
                        aria-describedby="profile-languages-hint"
                        placeholder="Search languages…"
                      />
                      <ComboboxContent
                        role="region"
                        aria-label="Language search results"
                      >
                        <ComboboxEmpty>No languages found.</ComboboxEmpty>
                        <ComboboxList aria-label="Languages">
                          {(item: (typeof languageOptions)[number]) => (
                            <ComboboxItem key={item.code} value={item}>
                              {item.name}
                            </ComboboxItem>
                          )}
                        </ComboboxList>
                      </ComboboxContent>
                    </Combobox>
                  </Field>
                  <Field className="w-auto">
                    <FieldLabel htmlFor={`profile-level-${code}`}>
                      Level
                    </FieldLabel>
                    <Select<Profile["languages"][string]>
                      items={languageLevelOptions.map((value) => ({
                        value,
                        label:
                          value === "native" ? "Native" : value.toUpperCase(),
                      }))}
                      value={level}
                      disabled={inactive}
                      onValueChange={(value) => {
                        if (value)
                          edit({ languages: { ...languages, [code]: value } })
                      }}
                    >
                      <SelectTrigger
                        id={`profile-level-${code}`}
                        aria-describedby="profile-languages-hint"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {languageLevelOptions.map((value) => (
                            <SelectItem key={value} value={value}>
                              {value === "native"
                                ? "Native"
                                : value.toUpperCase()}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={inactive}
                    aria-label={`Remove ${languageOptions.find((option) => option.code === code)?.name ?? code}`}
                    onClick={() => {
                      const updated = { ...languages }
                      delete updated[code]
                      edit({ languages: updated })
                    }}
                  >
                    Remove
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                className="w-fit"
                disabled={inactive || !nextLanguage}
                onClick={() => {
                  if (nextLanguage)
                    edit({
                      languages: { ...languages, [nextLanguage.code]: "a1" },
                    })
                }}
              >
                Add language
              </Button>
            </FieldSet>
            {mutation.isError && (
              <FieldError className="text-red-700 dark:text-red-300">
                Your preferences could not be saved. Please try again.
              </FieldError>
            )}
            <Field orientation="horizontal">
              <Button
                type="submit"
                disabled={inactive || !dirty}
                className="w-fit"
              >
                {mutation.isPending ? "Saving…" : "Save preferences"}
              </Button>
              <span role="status" className="text-sm text-muted-foreground">
                {dirty ? "Unsaved changes" : mutation.isSuccess ? "Saved" : ""}
              </span>
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>
    </form>
  )
}
