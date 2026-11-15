/**
 * Template B: template A with Technologies and Languages at the very bottom.
 */
import type { FilledTemplate } from "../../schema";
import {
  EarlierExperienceSection,
  EducationSection,
  ExperienceSection,
  LanguagesSection,
  ResumePage,
  TechnologiesSection,
} from "./parts";

export function TemplateB({ data }: { readonly data: FilledTemplate }) {
  return (
    <ResumePage data={data}>
      <ExperienceSection data={data} />
      <EarlierExperienceSection data={data} />
      <EducationSection data={data} />
      <LanguagesSection data={data} />
      <TechnologiesSection data={data} last />
    </ResumePage>
  );
}
