import { act, createElement, type ReactNode } from "react";
import { create, type ReactTestRenderer } from "react-test-renderer";
import type { ApiClient } from "../src/http";
import { createFoxingQueryClient, FoxingDataProvider, type StatusWriter } from "../src/provider";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Runs a hook in React itself. `now` is its latest answer; a call that changes state goes inside `act`. */
export function renderHook<T>(hook: () => T, inside: (hook: ReactNode) => ReactNode = (h) => h) {
  const seen = {} as { now: T };
  const Hook = () => {
    seen.now = hook();
    return null;
  };
  const tree = () => inside(createElement(Hook)) as React.ReactElement;
  let root!: ReactTestRenderer;
  act(() => void (root = create(tree())));
  return Object.assign(seen, {
    rerender: () => act(() => root.update(tree())),
    unmount: () => act(() => root.unmount()),
  });
}

/** A hook under the app's own provider, its calls answered by `api`; a write it hands back runs against `queryClient`. */
export function renderHookInApp<T>(hook: () => T, api: object, statusWriter?: StatusWriter) {
  const queryClient = createFoxingQueryClient();
  const rendered = renderHook(hook, (children) => {
    const props = { api: api as ApiClient, queryClient, statusWriter, children };
    return createElement(FoxingDataProvider, props);
  });
  return Object.assign(rendered, { queryClient });
}
