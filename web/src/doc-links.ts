// The pages of the documentation that the app links to. The documentation lives in docs/ beside the app (owner feedback F65),
// and a page of the documentation is one or two folders deep. Its frame names the way back to the root of the site in
// <meta name="app-root">, so these addresses are right from the app and from every page of the documentation alike.

const root = globalThis.document?.querySelector<HTMLMetaElement>('meta[name="app-root"]')?.content ?? "./";

export const DOC_LINKS = {
  /** The first page, "Start here". */
  docs: `${root}docs/`,
  basics: `${root}docs/basics/`,
  /** How a solver sees the values: codes in [0, 1]. */
  codes: `${root}docs/codes/`,
  /** The language of objectives, constraints and functions: what can be written. */
  language: `${root}docs/functions/#values`,
  /** Sequence: solvers one after another. */
  sequence: `${root}docs/solvers/#sequence`,
  ecosystem: `${root}docs/ecosystem/`,
  about: `${root}docs/about/`,
};
