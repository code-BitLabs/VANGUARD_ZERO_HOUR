import React, { createContext, useContext } from 'react';
import type { GameCommandPort, MusicCommandPort } from '@/src/engine/contracts/GameCommandPort';

const EngineHostContext = createContext<GameCommandPort | null>(null);

export interface EngineHostProviderProps {
  children: React.ReactNode;
  engine: GameCommandPort | null;
}

export function EngineHostProvider({
  children,
  engine,
}: EngineHostProviderProps): React.JSX.Element {
  return (
    <EngineHostContext.Provider value={engine}>
      {children}
    </EngineHostContext.Provider>
  );
}

export function useEngineHost(): GameCommandPort | null {
  return useContext(EngineHostContext);
}

export function useMusicHost(): MusicCommandPort | null {
  const host = useContext(EngineHostContext);
  return host?.music ?? null;
}
