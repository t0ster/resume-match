/** Template A: Technologies and Languages right after the summary. */
import type { FilledTemplate } from "../../schema";
import {
  EarlierExperienceSection,
  EducationSection,
  ExperienceSection,
  hasLanguages,
  LanguagesSection,
  ResumePage,
  TechnologiesSection,
} from "./parts";

export function TemplateA({ data }: { readonly data: FilledTemplate }) {
  return (
    <ResumePage data={data}>
      <TechnologiesSection data={data} />
      <ExperienceSection data={data} />
      <EarlierExperienceSection data={data} />
      <EducationSection data={data} last={!hasLanguages(data)} />
      <LanguagesSection data={data} last />
    </ResumePage>
  );
}
