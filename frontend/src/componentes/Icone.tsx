// Ícones em SVG. São decorativos (aria-hidden): o significado sempre vem também do texto ao lado.
const CAMINHOS = {
  confirmado: <><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.7 2.7L16.2 9.5" /></>,
  alerta: <><path d="M12 3.5 2.5 20h19z" /><path d="M12 10v4.5M12 17.2v.01" /></>,
  incompleto: <><circle cx="12" cy="12" r="9" strokeDasharray="3.2 3" /><path d="M8 12h8" /></>,
  urgente: <path d="M12 3c.8 3.6 5 5.2 5 10a5 5 0 0 1-10 0c0-2.4 1.3-3.9 2.4-5 .3 1.8 1.2 2.8 2.4 3-.9-2.9-.4-5.6.2-8z" />,
  calendario: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  externo: <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  documento: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 12h6M9 16h6" /></>,
  busca: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  filtro: <path d="M4 6h16M7 12h10M10 18h4" />,
  fechar: <path d="M6 6l12 12M18 6 6 18" />,
  voltar: <path d="M19 12H5M11 6l-6 6 6 6" />,
  recarregar: <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.01" /></>,
  vazio: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4M8.5 11h5" /></>,
} as const;

export type NomeIcone = keyof typeof CAMINHOS;

export function Icone({ nome, tamanho = 20, className }: { nome: NomeIcone; tamanho?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={tamanho}
      height={tamanho}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {CAMINHOS[nome]}
    </svg>
  );
}
