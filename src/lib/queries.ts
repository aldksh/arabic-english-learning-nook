import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { repo } from "./db";

const isBrowser = typeof window !== "undefined";

export function useDocs() {
  return useQuery({ queryKey: ["db", "docs"], queryFn: repo.listDocs, enabled: isBrowser });
}
export function useDoc(id: string) {
  return useQuery({
    queryKey: ["db", "doc", id],
    queryFn: async () => (await repo.getDoc(id)) ?? null,
    enabled: isBrowser,
  });
}
export function useMessages(docId: string) {
  return useQuery({ queryKey: ["db", "messages", docId], queryFn: () => repo.listMessages(docId), enabled: isBrowser });
}
export function useNotes(docId: string) {
  return useQuery({ queryKey: ["db", "notes", docId], queryFn: () => repo.listNotes(docId), enabled: isBrowser });
}
export function useSets() {
  return useQuery({ queryKey: ["db", "sets"], queryFn: repo.listSets, enabled: isBrowser });
}
export function useSet(id: string) {
  return useQuery({
    queryKey: ["db", "set", id],
    queryFn: async () => (await repo.getSet(id)) ?? null,
    enabled: isBrowser,
  });
}
export function useSimilar() {
  return useQuery({
    queryKey: ["db", "similar"],
    queryFn: async () => (await repo.getSimilar()) ?? null,
    enabled: isBrowser,
  });
}
export function usePlans() {
  return useQuery({ queryKey: ["db", "plans"], queryFn: repo.listPlans, enabled: isBrowser });
}

/** Call after any write so every screen re-reads from the device store. */
export function useRefresh() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ queryKey: ["db"] }), [qc]);
}
