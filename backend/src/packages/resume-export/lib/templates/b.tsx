/**
 * Template B: template A with Technologies and Languages at the very bottom, and each role's first description
 * item as an italic line under the role heading instead of a bullet.
 */
import type { FilledTemplate } from "../../schema";
import {
  EarlierExperienceSection,
  EducationSection,
  ExperienceSection,
  JobDescription,
  LanguagesSection,
  ResumePage,
  TechnologiesSection,
} from "./parts";

/** The first item as an italic line, the rest as bullets. */
function LeadDescription({ description }: { readonly description: ReadonlyArray<string> }) {
  const [lead, ...rest] = description;
  if (lead === undefined) return null;
  return (
    <>
      <p className="mt-1 italic">{lead}</p>
      <JobDescription description={rest} />
    </>
  );
}

export function TemplateB({ data }: { readonly data: FilledTemplate }) {
  return (
    <ResumePage data={data}>
      <ExperienceSection data={data} Description={LeadDescription} />
      <EarlierExperienceSection data={data} Description={LeadDescription} />
      <EducationSection data={data} />
      <LanguagesSection data={data} />
      <TechnologiesSection data={data} last />
    </ResumePage>
  );
}
