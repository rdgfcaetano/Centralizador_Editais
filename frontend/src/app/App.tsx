import { useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createBrowserRouter, RouterProvider, type RouteObject } from "react-router";
import { criarQueryClient } from "../api/consultas.ts";
import { BuscaPagina } from "../paginas/BuscaPagina.tsx";
import { EditalPagina } from "../paginas/EditalPagina.tsx";
import { NaoEncontradaPagina } from "../paginas/NaoEncontradaPagina.tsx";
import { Layout } from "./Layout.tsx";

// Rotas como objetos (data router): o mesmo formato serve para pré-renderizar ou migrar para o
// modo framework do React Router quando o SEO das páginas de edital for prioridade.
export const ROTAS: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { index: true, element: <BuscaPagina /> },
      { path: "editais/:id", element: <EditalPagina /> },
      { path: "*", element: <NaoEncontradaPagina /> },
    ],
  },
];

export function App() {
  const [queryClient] = useState(criarQueryClient);
  const [router] = useState(() => createBrowserRouter(ROTAS));
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
