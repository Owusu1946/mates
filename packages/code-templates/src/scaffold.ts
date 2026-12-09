import { PROJECT_FILE } from "./project.js";
import type { Template } from "./templates.js";

/** Everything it takes to start a project from a template, for whoever runs it (cloud or PC). */
export type Scaffold = {
  /** Run in order, in the empty project folder; any failure stops the scaffold. */
  commands: string[];
  /** Written after the commands, relative to the folder. */
  files: Record<string, string>;
  /** Run last: the project's first commit (T3 Code's `scaffoldRepository`). */
  commit: string[];
};

const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

export function scaffold(template: Template, input: { name: string; author: { name: string; email: string } }): Scaffold {
  const files = { ...template.files(input.name) };
  if (template.project.scripts.length) files[PROJECT_FILE] = `${JSON.stringify(template.project, null, 2)}\n`;
  const identity = `-c user.name=${quote(input.author.name)} -c user.email=${quote(input.author.email)}`;
  return {
    commands: template.create,
    files,
    commit: [
      // Some scaffolders make the repository themselves; running init again is harmless.
      "git init -q -b main",
      // The project's own .gitignore decides what's kept; core.safecrlf off so LF files aren't
      // refused under CRLF conversion (T3 Code's).
      "git -c core.safecrlf=false add -A",
      `git ${identity} commit -q -m ${quote(`Start ${input.name} from the ${template.name} template`)}`,
    ],
  };
}
