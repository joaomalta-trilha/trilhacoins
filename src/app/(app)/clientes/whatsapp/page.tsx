import { exigirGestao } from "@/lib/auth/sessao";
import {
  type ClienteRow,
  type GrupoLigadoRow,
  MigracaoPendenteError,
  type RemetenteRow,
  diretorioPessoas,
  listarClientes,
  listarGruposLigados,
  listarRemetentesWhatsApp,
} from "@/lib/data/hub";
import { type LeituraGrupos, buscarGruposDoWhatsApp } from "@/lib/data/whatsapp";
import { numeroParaMostrar, quemFala, sugerirClienteDoGrupo } from "@/lib/hub/whatsapp";
import { AvisoMigracao, Cena, PaginaTopo, Voltar } from "@/components/hub/basicos";
import { type LinhaGrupo, type LinhaRemetente, VinculoWhatsApp } from "@/components/hub/vinculo-whatsapp";

export const metadata = { title: "Grupos do WhatsApp" };

const diaMes = (ms: number) =>
  new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Maceio" });

/** Por que a lista de grupos está vazia. */
function avisoDaLeitura(leitura: LeituraGrupos): string | null {
  if (leitura.ok) return null;
  if (leitura.motivo === "sem-configuracao") {
    return "O WhatsApp da Trilha ainda não está ligado ao Hub: faltam o endereço e o token da instância da Uazapi (UAZAPI_URL e UAZAPI_TOKEN) na Vercel.";
  }
  if (leitura.motivo === "chave-recusada") {
    return "A Uazapi recusou o token guardado na Vercel. Confira se o UAZAPI_TOKEN é o da instância do número da Trilha.";
  }
  return "A Uazapi não respondeu agora. Os vínculos salvos continuam valendo; tente de novo em um minuto.";
}

/**
 * Grupos do WhatsApp (gestão): cada grupo em que o número da Trilha está
 * fica ligado ao cliente dele. Só as mensagens de grupos ligados são
 * guardadas (o texto por 90 dias). Embaixo, quem fala nos grupos, para
 * marcar quem é da Trilha.
 */
export default async function GruposWhatsAppPage() {
  await exigirGestao();

  let clientes: ClienteRow[];
  let ligados: GrupoLigadoRow[];
  let vistos: RemetenteRow[];
  try {
    [clientes, ligados, vistos] = await Promise.all([listarClientes(), listarGruposLigados(), listarRemetentesWhatsApp()]);
  } catch (e) {
    if (e instanceof MigracaoPendenteError) {
      return (
        <Cena>
          <div className="acoes-topo">
            <Voltar href="/clientes">Clientes</Voltar>
          </div>
          <PaginaTopo titulo="Grupos do WhatsApp" />
          <div style={{ marginTop: 28 }}>
            <AvisoMigracao />
          </div>
        </Cena>
      );
    }
    throw e;
  }
  const [leitura, pessoas] = await Promise.all([buscarGruposDoWhatsApp(), diretorioPessoas().catch(() => [])]);

  // a escolha do vínculo: clientes que ainda estão com a Trilha (quem saiu só aparece se já estiver ligado)
  const ligadoPorGrupo = new Map(ligados.map((g) => [g.id, g]));
  const idsLigados = new Set(ligados.map((g) => g.clienteId).filter(Boolean));
  const opcoes = clientes
    .filter((c) => c.status !== "saiu" || idsLigados.has(c.id))
    .map((c) => ({ id: c.id, nome: c.nome }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

  const doServico = leitura.ok ? leitura.grupos : [];
  const vistosNoServico = new Set(doServico.map((g) => g.id));
  const linhas: LinhaGrupo[] = [
    ...doServico.map((g) => {
      const salvo = ligadoPorGrupo.get(g.id);
      const escolha = salvo ? (salvo.naoEDeCliente ? "nao-e-de-cliente" : (salvo.clienteId ?? "")) : "";
      return {
        id: g.id,
        nome: g.nome,
        participantes: g.participantes,
        ultima: g.ultimaMensagem ? diaMes(g.ultimaMensagem) : null,
        escolha,
        saiu: false,
        sugestao: escolha ? null : sugerirClienteDoGrupo(g.nome, opcoes),
      };
    }),
    // vínculo salvo de grupo que a Uazapi não mostra mais (o número saiu do grupo); com a Uazapi fora do ar, não dá para saber
    ...(leitura.ok
      ? ligados
          .filter((g) => !vistosNoServico.has(g.id))
          .map((g) => ({
            id: g.id,
            nome: g.nome ?? "Grupo sem nome",
            participantes: null,
            ultima: null,
            escolha: g.naoEDeCliente ? "nao-e-de-cliente" : (g.clienteId ?? ""),
            saiu: true,
            sugestao: null,
          }))
      : []),
  ];

  const daTrilha = pessoas
    .filter((p) => p.nome)
    .map((p) => ({ id: p.id, nome: p.nome, telefone: null }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const remetentes: LinhaRemetente[] = vistos.map((r) => {
    const quem = quemFala(r, daTrilha);
    return {
      id: r.id,
      nome: r.nome ?? "Sem nome no WhatsApp",
      numero: numeroParaMostrar(r.id, r.telefone),
      pessoaId: r.usuarioId ?? "",
      peloNumero: r.ligadoPeloNumero,
      sugestao: !r.usuarioId && quem.tipo === "sugestao" ? { id: quem.pessoa.id, nome: quem.pessoa.nome } : null,
    };
  });

  const comCliente = linhas.filter((l) => l.escolha && l.escolha !== "nao-e-de-cliente").length;
  const aviso = avisoDaLeitura(leitura);

  return (
    <Cena>
      <div className="acoes-topo">
        <Voltar href="/clientes">Clientes</Voltar>
      </div>
      <PaginaTopo
        titulo="Grupos do WhatsApp"
        lede={`O número da Trilha está nos grupos dos clientes, e o Hub só escuta. Aqui cada grupo fica ligado ao cliente dele: só as mensagens de grupos ligados são guardadas, o texto por 90 dias, e cada assessor vê só as dos próprios clientes. ${comCliente} de ${linhas.length} grupos ligados a um cliente.`}
      />
      {aviso && (
        <div className="aviso aviso-atencao" style={{ marginTop: 28 }}>
          {aviso}
        </div>
      )}
      <VinculoWhatsApp
        grupos={linhas}
        clientes={opcoes}
        remetentes={remetentes}
        pessoas={daTrilha.map((p) => ({ id: p.id, nome: p.nome }))}
        lidosEm={leitura.ok ? leitura.lidosEm : null}
      />
    </Cena>
  );
}
