/** The resume templates' registry: every template ID has exactly one component. */
import type { FunctionComponent } from "react";

import type { FilledTemplate, ResumeTemplateId } from "../../schema";
import { TemplateA } from "./a";
import { TemplateB } from "./b";
import { TemplateC } from "./c";

export const resumeTemplates = {
  a: TemplateA,
  b: TemplateB,
  c: TemplateC,
} satisfies Record<ResumeTemplateId, FunctionComponent<{ readonly data: FilledTemplate }>>;
