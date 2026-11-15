/** Template C: template B without Technologies and Languages. */
import type { FilledTemplate } from "../../schema";
import {
  EarlierExperienceSection,
  EducationSection,
  ExperienceSection,
  hasLanguages,
  LanguagesSection,
  ResumePage,
} from "./parts";

export function TemplateC({ data }: { readonly data: FilledTemplate }) {
  return (
    <ResumePage data={data}>
      <ExperienceSection data={data} />
      <EarlierExperienceSection data={data} />
      <EducationSection data={data} last={!hasLanguages(data)} />
      <LanguagesSection data={data} last />
    </ResumePage>
  );
}
