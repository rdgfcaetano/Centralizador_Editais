import type { ReactNode } from "react";
import { Icone, type NomeIcone } from "./Icone.tsx";
import estilos from "./EstadoMensagem.module.css";

interface Props {
  tipo: "vazio" | "erro";
  titulo: string;
  children?: ReactNode;
  /** Ação clara para sair do estado: limpar filtros, tentar de novo, voltar. */
  acao?: ReactNode;
  compacto?: boolean;
}

/** Estados vazio e de erro, sempre com uma ação. Erros são anunciados a leitores de tela (role="alert"). */
export function EstadoMensagem({ tipo, titulo, children, acao, compacto = false }: Props) {
  const icone: NomeIcone = tipo === "erro" ? "alerta" : "vazio";
  return (
    <div className={`${estilos.estado} ${estilos[tipo]} ${compacto ? estilos.compacto : ""}`} role={tipo === "erro" ? "alert" : undefined}>
      <Icone nome={icone} tamanho={compacto ? 24 : 40} className={estilos.icone} />
      <p className={estilos.titulo}>{titulo}</p>
      {children && <div className={estilos.texto}>{children}</div>}
      {acao && <div className={estilos.acao}>{acao}</div>}
    </div>
  );
}
