import { createContext } from "react";
export type Draft = {
  uri: string;
  width: number;
  height: number;
  name: string;
  description: string;
};
export const RemixDraft = createContext<{
  draft?: Draft;
  setDraft: (draft?: Draft) => void;
}>({ setDraft: () => {} });
