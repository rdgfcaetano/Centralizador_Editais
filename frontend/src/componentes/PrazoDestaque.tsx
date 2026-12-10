import { descreverPrazo, type CamposDoPrazo } from "../apresentacao/prazo.ts";
import { Icone, type NomeIcone } from "./Icone.tsx";
import estilos from "./PrazoDestaque.module.css";

type Props = CamposDoPrazo & {
  tamanho?: "card" | "pagina";
};

/** O prazo de inscrição em primeiro plano, com o tratamento de incerteza quando a data não foi confirmada. */
export function PrazoDestaque({ tamanho = "card", ...edital }: Props) {
  const prazo = descreverPrazo(edital);
  const icone: NomeIcone = prazo.tipo === "nao_confirmado" ? "incompleto" : "calendario";
  return (
    <div className={`${estilos.prazo} ${estilos[prazo.tipo]} ${estilos[tamanho]}`}>
      <p className={estilos.titulo}>
        <Icone nome={icone} tamanho={tamanho === "pagina" ? 24 : 20} />
        <span>{prazo.titulo}</span>
      </p>
      {prazo.detalhe && (
        <p className={prazo.urgencia ? `${estilos.urgencia} ${estilos[prazo.urgencia]}` : estilos.detalhe}>
          {prazo.urgencia && <Icone nome="urgente" tamanho={16} />}
          {prazo.detalhe}
        </p>
      )}
      {prazo.nota && (
        <p className={estilos.nota}>
          <Icone nome="info" tamanho={14} />
          {prazo.nota}
        </p>
      )}
    </div>
  );
}
