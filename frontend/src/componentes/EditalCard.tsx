import type { ReactNode } from "react";
import { Link } from "react-router";
import type { EditalResumo } from "../api/tipos.ts";
import { rotas } from "../app/rotas.ts";
import { CATEGORIA, nomesDasAreas } from "../apresentacao/rotulos.ts";
import { PrazoDestaque } from "./PrazoDestaque.tsx";
import { SeloValidacao } from "./SeloValidacao.tsx";
import estilos from "./EditalCard.module.css";

interface Props {
  edital: EditalResumo;
  /**
   * Espaço opcional no topo do card, reservado para as recomendações personalizadas (por exemplo,
   * um selo "92% compatível" no feed "Para você"). Sem conteúdo, o espaço não aparece.
   */
  destaque?: ReactNode;
  /** Query string da busca de origem, para o detalhe oferecer "Voltar" para a mesma pesquisa. */
  busca?: string;
}

export function EditalCard({ edital, destaque, busca }: Props) {
  const instituicao = edital.instituicao.sigla ?? edital.instituicao.nome;
  return (
    <article className={estilos.card}>
      {destaque && <div className={estilos.destaque}>{destaque}</div>}
      <p className={estilos.meta}>
        <span className={estilos.instituicao} title={edital.instituicao.nome}>
          {instituicao}
        </span>
        <span>{edital.categoria ? CATEGORIA[edital.categoria] : "Categoria não informada"}</span>
        <span aria-hidden="true">·</span>
        <span>{nomesDasAreas(edital.areas) ?? "Área não identificada"}</span>
      </p>
      <h3 className={estilos.titulo}>
        <Link to={rotas.edital(edital.id)} state={{ busca }} className={estilos.link} data-card-link>
          {edital.titulo}
        </Link>
      </h3>
      <PrazoDestaque {...edital} />
      <div className={estilos.rodape}>
        <SeloValidacao estado={edital.estadoValidacao} />
      </div>
    </article>
  );
}
