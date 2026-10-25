import { useState } from "react"
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { useHydrated } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import type { Profile } from "@repo/backend/api/client"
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
import { updateProfile } from "#pages/dev-profile/api/profile.functions.ts"
import { profileQueryOptions } from "#pages/dev-profile/api/profile.queries.ts"
import {
  countryOptions,
  workArrangementOptions,
} from "#pages/dev-profile/profile-options.ts"

type CountryOption = (typeof countryOptions)[number]

/**
 * Profile preferences panel: country of residence and accepted work arrangements, shared by all
 * resumes. Saving replaces the profile; employment types and languages are kept as loaded.
 */
export function ProfilePreferences() {
  const { data: profile } = useSuspenseQuery(profileQueryOptions)
  const queryClient = useQueryClient()
  const hydrated = useHydrated()
  const save = useServerFn(updateProfile)
  const [country, setCountry] = useState<CountryOption | null>(
    countryOptions.find((option) => option.code === profile.country) ?? null
  )
  const [locationTypes, setLocationTypes] = useState<
    ReadonlyArray<Profile["locationTypes"][number]>
  >(profile.locationTypes)
  const mutation = useMutation({
    mutationFn: (data: Profile) => save({ data }),
    onSuccess: (saved) =>
      queryClient.setQueryData(profileQueryOptions.queryKey, saved),
  })
  const dirty =
    (country?.code ?? null) !== profile.country ||
    workArrangementOptions.some(
      ({ value }) =>
        locationTypes.includes(value) !== profile.locationTypes.includes(value)
    )
  const inactive = !hydrated || mutation.isPending

  return (
    <form
      noValidate
      aria-busy={mutation.isPending}
      onSubmit={(event) => {
        event.preventDefault()
        mutation.mutate({
          ...profile,
          country: country?.code ?? null,
          locationTypes: workArrangementOptions
            .filter(({ value }) => locationTypes.includes(value))
            .map(({ value }) => value),
        })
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
                  setCountry(value)
                  mutation.reset()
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
                          setLocationTypes((current) =>
                            checked
                              ? [...current, arrangement.value]
                              : current.filter(
                                  (value) => value !== arrangement.value
                                )
                          )
                          mutation.reset()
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
