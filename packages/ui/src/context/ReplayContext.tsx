import { createContext, useContext } from 'react';

export interface ReplayState {
  token: number;
  startedAt: number;
  scale: number;
}

export const ReplayContext = createContext<ReplayState>({
  token: 0,
  startedAt: 0,
  scale: 1,
});

export function useReplay(): ReplayState {
  return useContext(ReplayContext);
}
