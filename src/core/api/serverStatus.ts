import { create } from 'zustand';

/** Whether the last request got an answer from the server. Set by the api client. */
export const useServerStatus = create(() => ({ reachable: true }));
