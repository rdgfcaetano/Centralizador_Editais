import { Link } from "react-router";
import { rotas } from "../app/rotas.ts";
import { useTituloDaPagina } from "../app/useTituloDaPagina.ts";
import { EstadoMensagem } from "../componentes/EstadoMensagem.tsx";
import botao from "../componentes/Botao.module.css";

export function NaoEncontradaPagina() {
  useTituloDaPagina("Página não encontrada");
  return (
    <>
      <h1 className="visualmente-oculto">Página não encontrada</h1>
      <EstadoMensagem
        tipo="vazio"
        titulo="Essa página não existe."
        acao={
          <Link to={rotas.busca} className={`${botao.botao} ${botao.primario}`}>
            Ir para a busca de editais
          </Link>
        }
      >
        Pode ser um link antigo ou digitado errado.
      </EstadoMensagem>
    </>
  );
}
