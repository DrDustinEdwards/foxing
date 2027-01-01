// What /login and /signup are drawn from.
import { signInMethods } from "@dustinedwards/site-runtime/sign-in";
import type { RouterContextProvider } from "react-router";
import { cloudflareContext } from "~/context";
import { nextFrom } from "./sign-in-path";
import { viaOf } from "./signup-source.server";

type Args = { context: Readonly<RouterContextProvider>; request: Request };

export const signInPage = ({ context, request }: Args) => ({
  methods: signInMethods(context.get(cloudflareContext).env, { social: true }),
  next: nextFrom(request),
  via: viaOf(request),
});
