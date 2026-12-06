// "What can I write?" beside the places where code is written: a link to the chapter of the
// documentation on the language (owner feedback F36), in a new tab so the work stays open.

import { DOC_LINKS } from "./doc-links.ts";
import { Icon } from "./ui/Icon.tsx";

export function LanguageGuide() {
  return (
    <a className="btn btn-quiet" href={DOC_LINKS.language} target="_blank" rel="noopener">
      <Icon name="book-open" />What can I write?<span className="visually-hidden"> (opens the documentation in a new tab)</span>
    </a>
  );
}
