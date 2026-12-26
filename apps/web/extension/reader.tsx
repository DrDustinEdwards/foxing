// The extension's one page: the shelf of books kept on this computer, and Foxing's reader for the one that is open.
import { createApiClient, createFoxingQueryClient, FoxingDataProvider } from "@foxing/client";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createHashRouter, Navigate, RouterProvider } from "react-router";
import { localFetch } from "./local-api";
import { Read } from "./read";
import "./reader.css";
import { Shelf } from "./shelf";

// The page follows the computer's light or dark setting, except while a book is open: the reader's page has its own theme.
const dark = matchMedia("(prefers-color-scheme: dark)");
const followTheme = () => {
  const page = document.documentElement.dataset;
  if (!page.canvas) page.theme = dark.matches ? "dark" : "light";
};
followTheme();
dark.addEventListener("change", followTheme);

const router = createHashRouter([
  { path: "/library", Component: Shelf },
  { path: "/read/:id", Component: Read },
  { path: "*", element: <Navigate to="/library" replace /> },
]);

const api = createApiClient({ fetch: localFetch });
const queryClient = createFoxingQueryClient();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <FoxingDataProvider api={api} queryClient={queryClient}>
      <RouterProvider router={router} />
    </FoxingDataProvider>
  </StrictMode>,
);
