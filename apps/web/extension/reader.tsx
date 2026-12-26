// The extension's one page: the shelf of books kept on this computer, and Foxing's reader for the one that is open.
import { createApiClient, createFoxingQueryClient, FoxingDataProvider } from "@foxing/client";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createHashRouter, Navigate, RouterProvider } from "react-router";
import { localFetch } from "./local-api";
import { Read } from "./read";
import "./reader.css";
import "./theme";
import { Shelf } from "./shelf";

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
