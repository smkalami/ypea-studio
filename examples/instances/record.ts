// The record of a known instance of the problem library: where it comes from, under which terms,
// and its best known value with where that value is published. The list is examples/instances/index.ts.

export interface InstanceRecord {
  id: string;
  /** The problem type of the gallery: the id of its generator. */
  type: string;
  name: string;
  /** Its size in a few words. */
  size: string;
  source: string;
  url: string;
  citation: string;
  license: string;
  licenseUrl?: string;
  /** The best known value, the words for it, and where it is published. */
  best: { value: number; words: string; source: string; url: string };
  /** When the source file was fetched from its page. */
  fetched: string;
}
