import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { api, ApiError } from '../api/client';
import type { LoanRequest, ProfileRead, SnapshotRead, StrategyName } from '../types/api';

export interface CopilotScenarioContext {
  selectedStrategy?: StrategyName | null;
  scenarioBudgetPaise?: number | null;
  scenarioHorizonDays?: number;
  customRepaymentsPaise?: Record<string, number> | null;
  loanScenario?: LoanRequest | null;
}

interface WorkspaceContextValue {
  profiles: ProfileRead[];
  activeProfileId: number | null;
  activeProfile: ProfileRead | null;
  snapshots: SnapshotRead[];
  selectedSnapshotId: number | null;
  activeSnapshot: SnapshotRead | null;
  loadingProfiles: boolean;
  loadingSnapshots: boolean;
  profileError: string | null;
  snapshotError: string | null;
  dataVersion: number;
  copilotContext: CopilotScenarioContext;
  setCopilotContext: (patch: CopilotScenarioContext) => void;
  selectProfile: (profileId: number | null) => void;
  selectSnapshot: (snapshotId: number | null) => void;
  refreshProfiles: (preferredProfileId?: number | null) => Promise<void>;
  refreshSnapshots: () => Promise<void>;
  bumpDataVersion: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | undefined>(undefined);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [profiles, setProfiles] = useState<ProfileRead[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<number | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotRead[]>([]);
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<number | null>(null);
  const [loadingProfiles, setLoadingProfiles] = useState(true);
  const [loadingSnapshots, setLoadingSnapshots] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [copilotContext, setCopilotContextState] = useState<CopilotScenarioContext>({});

  const profileAbortRef = useRef<AbortController | null>(null);
  const snapshotAbortRef = useRef<AbortController | null>(null);

  const setCopilotContext = useCallback((patch: CopilotScenarioContext) => {
    setCopilotContextState((prev) => ({ ...prev, ...patch }));
  }, []);

  const bumpDataVersion = useCallback(() => {
    setDataVersion((v) => v + 1);
  }, []);

  const refreshProfiles = useCallback(async (preferredProfileId?: number | null) => {
    profileAbortRef.current?.abort();
    const controller = new AbortController();
    profileAbortRef.current = controller;

    setLoadingProfiles(true);
    setProfileError(null);
    try {
      const list = await api.listProfiles(controller.signal);
      setProfiles(list);
      setActiveProfileId((prev) => {
        if (preferredProfileId !== undefined) {
          if (preferredProfileId === null) return null;
          return list.some((p) => p.id === preferredProfileId) ? preferredProfileId : list[0]?.id ?? null;
        }
        if (prev !== null && list.some((p) => p.id === prev)) {
          return prev;
        }
        return list[0]?.id ?? null;
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setProfileError(err instanceof ApiError ? err.message : 'Failed to load profiles.');
    } finally {
      if (!controller.signal.aborted) {
        setLoadingProfiles(false);
      }
    }
  }, []);

  const refreshSnapshots = useCallback(async () => {
    if (activeProfileId === null) {
      setSnapshots([]);
      setSelectedSnapshotId(null);
      setSnapshotError(null);
      return;
    }

    snapshotAbortRef.current?.abort();
    const controller = new AbortController();
    snapshotAbortRef.current = controller;

    setLoadingSnapshots(true);
    setSnapshotError(null);
    try {
      const list = await api.listSnapshots(activeProfileId, controller.signal);
      setSnapshots(list);
      setSelectedSnapshotId((prev) => {
        if (prev !== null && list.some((s) => s.id === prev)) {
          return prev;
        }
        return list[0]?.id ?? null;
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setSnapshots([]);
      setSelectedSnapshotId(null);
      setSnapshotError(err instanceof ApiError ? err.message : 'Failed to load observations.');
    } finally {
      if (!controller.signal.aborted) {
        setLoadingSnapshots(false);
      }
    }
  }, [activeProfileId]);

  useEffect(() => {
    void refreshProfiles();
    return () => profileAbortRef.current?.abort();
  }, [refreshProfiles]);

  useEffect(() => {
    setSelectedSnapshotId(null);
    void refreshSnapshots();
    return () => snapshotAbortRef.current?.abort();
  }, [activeProfileId, refreshSnapshots]);

  const selectProfile = useCallback((profileId: number | null) => {
    setActiveProfileId(profileId);
    setSelectedSnapshotId(null);
    setSnapshots([]);
    setCopilotContextState({});
  }, []);

  const selectSnapshot = useCallback((snapshotId: number | null) => {
    setSelectedSnapshotId(snapshotId);
    setCopilotContextState({});
  }, []);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) ?? null,
    [profiles, activeProfileId]
  );

  const activeSnapshot = useMemo(() => {
    if (snapshots.length === 0) return null;
    if (selectedSnapshotId === null) return snapshots[0];
    return snapshots.find((s) => s.id === selectedSnapshotId) ?? snapshots[0];
  }, [snapshots, selectedSnapshotId]);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      profiles,
      activeProfileId,
      activeProfile,
      snapshots,
      selectedSnapshotId,
      activeSnapshot,
      loadingProfiles,
      loadingSnapshots,
      profileError,
      snapshotError,
      dataVersion,
      copilotContext,
      setCopilotContext,
      selectProfile,
      selectSnapshot,
      refreshProfiles,
      refreshSnapshots,
      bumpDataVersion,
    }),
    [
      profiles,
      activeProfileId,
      activeProfile,
      snapshots,
      selectedSnapshotId,
      activeSnapshot,
      loadingProfiles,
      loadingSnapshots,
      profileError,
      snapshotError,
      dataVersion,
      copilotContext,
      setCopilotContext,
      selectProfile,
      selectSnapshot,
      refreshProfiles,
      refreshSnapshots,
      bumpDataVersion,
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within a WorkspaceProvider');
  }
  return ctx;
}
