import estilos from "./Esqueleto.module.css";

/** Blocos cinza no formato do conteúdo que está carregando. Ocultos para leitores de tela. */
export function Linha({ largura = "100%", altura = "1em" }: { largura?: string; altura?: string }) {
  return <span className={estilos.linha} style={{ width: largura, height: altura }} aria-hidden="true" />;
}

export function CardEsqueleto() {
  return (
    <div className={estilos.card} aria-hidden="true">
      <Linha largura="35%" />
      <Linha largura="95%" altura="1.4em" />
      <Linha largura="70%" altura="1.4em" />
      <Linha largura="100%" altura="3.5em" />
      <Linha largura="40%" />
    </div>
  );
}

export function ChipsEsqueleto() {
  return (
    <div className={estilos.chips} aria-hidden="true">
      <Linha largura="5rem" altura="2.25rem" />
      <Linha largura="6rem" altura="2.25rem" />
      <Linha largura="4rem" altura="2.25rem" />
    </div>
  );
}
