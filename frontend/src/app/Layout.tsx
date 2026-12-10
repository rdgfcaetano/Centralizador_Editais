import { Link, Outlet, ScrollRestoration } from "react-router";
import { MARCA } from "./marca.ts";
import { rotas } from "./rotas.ts";
import estilos from "./Layout.module.css";

export function Layout() {
  return (
    <>
      <a className="pular-para-conteudo" href="#conteudo">
        Pular para o conteúdo
      </a>
      <header className={estilos.cabecalho}>
        <div className={estilos.faixa}>
          <Link to={rotas.busca} className={estilos.marca}>
            <span className={estilos.simbolo} aria-hidden="true">
              E
            </span>
            {MARCA.nome}
          </Link>
        </div>
      </header>
      <main id="conteudo" className={estilos.conteudo} tabIndex={-1}>
        <Outlet />
      </main>
      <footer className={estilos.rodape}>
        <p>{MARCA.aviso}</p>
      </footer>
      <ScrollRestoration />
    </>
  );
}
