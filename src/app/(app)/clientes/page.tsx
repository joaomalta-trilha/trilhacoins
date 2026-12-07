import Link from "next/link";
import { redirect } from "next/navigation";
import { Briefcase, Link2, MessageCircle, Plus } from "lucide-react";
import { obterContexto } from "@/lib/hub/contexto";
import {
  type ClienteRow,
  MigracaoPendenteError,
  clientesComDossie,
  coordenacaoPorAssessor,
  diretorioAssessores,
  diretorioPessoas,
  listarClientes,
  listarTodasLiberacoes,
  obterDossiesDe,
} from "@/lib/data/hub";
import { completudeDoDossie } from "@/lib/hub/formulario-dossie";
import { AvisoMigracao, Cena, Ic, PaginaTopo, iniciais } from "@/components/hub/basicos";
import { type CartaoCliente, type Filtro, type GrupoClientes, ListaClientes } from "@/components/hub/lista-clientes";
import { SeletorVerComo } from "@/components/hub/ver-como";
import { CentralClientes } from "@/components/hub/central-clientes";
import { type LinhaCliente, contaNaBase, pendenciaDaTabela, statusDaTabela } from "@/lib/hub/central-clientes";
import { listarAssessoresAtivos } from "@/lib/data/repo";

export async function generateMetadata() {
  const ctx = await obterContexto();
  return { title: ctx?.modo === "assessor" ? "Minha carteira" : "Clientes" };
}

const FILTROS_VALIDOS: Filtro[] = ["todos", "atencao", "sem-dossie", "sem-assessor", "pausados"];

/** Cartão da Minha carteira. Sem a nota de exigência: ela é só da gestão e nem chega ao navegador do assessor. */
function cartao(c: ClienteRow, comDossie: Set<string>): CartaoCliente {
  return {
    slug: c.slug,
    nome: c.nome,
    iniciais: iniciais(c.nome),
    frase: c.frase || c.objetivo,
    pacote: c.pacote,
    status: c.status,
    pts: null,
    pedeAtencao: c.pedeAtencao,
    piloto: c.pilotoAssistente,
    temDossie: comDossie.has(c.id),
    abertoATodos: c.dossieAbertoATodos,
  };
}

/** Quem pede atenção primeiro, depois por nome. */
const ordem = (a: ClienteRow, b: ClienteRow) => Number(b.pedeAtencao) - Number(a.pedeAtencao) || a.nome.localeCompare(b.nome);

export default async function ClientesPage({
  searchParams,
}: {
  searchParams: Promise<{ filtro?: string; status?: string; pendencia?: string }>;
}) {
  const ctx = await obterContexto();
  if (!ctx) redirect("/");
  const { filtro, status, pendencia } = await searchParams;
  const filtroInicial = FILTROS_VALIDOS.includes(filtro as Filtro) ? (filtro as Filtro) : "todos";

  let clientes: ClienteRow[];
  let comDossie: Set<string>;
  let nomes: Map<string, string>;
  let liberacoes: { clienteId: string; assessorId: string }[];
  try {
    [clientes, comDossie, nomes, liberacoes] = await Promise.all([
      listarClientes(),
      clientesComDossie(),
      diretorioAssessores().then((l) => new Map(l.map((a) => [a.id, a.nome]))),
      listarTodasLiberacoes(),
    ]);
  } catch (e) {
    if (e instanceof MigracaoPendenteError) {
      return (
        <Cena>
          <PaginaTopo titulo={ctx.modo === "gestao" ? "Clientes" : "Minha carteira"} />
          <div style={{ marginTop: 28 }}>
            <AvisoMigracao />
          </div>
        </Cena>
      );
    }
    throw e;
  }

  // ---------------- experiência do assessor ----------------
  if (ctx.modo === "assessor") {
    const alvo = ctx.assessorAlvo;
    // pausado (stand by) continua na lista, depois dos ativos, mas fica fora da conta
    const meus = clientes
      .filter((c) => alvo && c.assessorId === alvo.id && c.status !== "saiu")
      .sort((a, b) => Number(contaNaBase(b)) - Number(contaNaBase(a)) || ordem(a, b));
    const ativos = meus.filter(contaNaBase);
    const pausados = meus.length - ativos.length;
    const liberadosIds = new Set(liberacoes.filter((l) => l.assessorId === alvo?.id).map((l) => l.clienteId));
    const liberados = clientes
      .filter((c) => c.assessorId !== alvo?.id && (c.dossieAbertoATodos || liberadosIds.has(c.id)))
      .sort(ordem);
    const atencao = ativos.filter((c) => c.pedeAtencao).length;

    const grupos: GrupoClientes[] = [
      {
        chave: "minha",
        titulo: alvo && ctx.sessao.papel !== "assessor" ? `Carteira de ${alvo.nome}` : "Sua carteira",
        subtitulo: `${ativos.length} ${ativos.length === 1 ? "cliente ativo" : "clientes ativos"}${
          pausados ? ` e ${pausados} ${pausados === 1 ? "pausado" : "pausados"}` : ""
        }, quem pede atenção primeiro`,
        clientes: meus.map((c) => cartao(c, comDossie)),
      },
    ];
    if (liberados.length) {
      grupos.push({
        chave: "liberados",
        titulo: "Liberados pela gestão",
        subtitulo: "Dossiês de outras carteiras que a gestão abriu para você",
        clientes: liberados.map((c) => cartao(c, comDossie)),
      });
    }

    return (
      <Cena>
        <PaginaTopo
          titulo="Minha carteira"
          lede="Um dossiê por cliente: objetivo, meta, contatos, atalhos para as contas, rotina da semana, cuidados e a análise da conta."
          lado={
            <div className="card carteira-cartao">
              <div className="card-hd">
                <Ic>
                  <Briefcase strokeWidth={1.6} />
                </Ic>
                {alvo?.nivel && <span className="chip">{alvo.nivel}</span>}
              </div>
              <div className="num grande">
                {ativos.length}
                <small>{ativos.length === 1 ? "cliente ativo" : "clientes ativos"}</small>
              </div>
              <div className="linha-meta">
                <span>
                  {atencao ? `${atencao} ${atencao === 1 ? "pede" : "pedem"} atenção` : "Ninguém pede atenção agora"}
                </span>
                {pausados > 0 && (
                  <span>
                    {pausados} {pausados === 1 ? "pausado fica" : "pausados ficam"} fora da conta
                  </span>
                )}
              </div>
            </div>
          }
        >
          <SeletorVerComo opcoes={ctx.opcoesVerComo} selecionadoId={alvo?.id ?? null} />
        </PaginaTopo>
        {!alvo && (
          <div className="aviso aviso-atencao" style={{ marginTop: 28 }}>
            Seu acesso está liberado, mas ainda não foi vinculado a um assessor. Peça à diretoria para escolher o seu nome
            em Usuários.
          </div>
        )}
        <ListaClientes grupos={grupos} mostrarGestao={false} filtroInicial={filtroInicial} />
      </Cena>
    );
  }

  // ---------------- experiência da gestão: a planilha de controle ----------------
  const [coordenacaoDoAssessor, dossies, assessoresAtivos, pessoas] = await Promise.all([
    coordenacaoPorAssessor().catch(() => new Map<string, string[]>()),
    obterDossiesDe(clientes.map((c) => c.id)),
    listarAssessoresAtivos().catch(() => []),
    diretorioPessoas().catch(() => []),
  ]);

  // com a migration 0010 a coordenação é do cliente; antes dela, vem do assessor
  const coordenacaoPorCliente = clientes.some((c) => c.coordenacaoId !== undefined);
  const coordenadoras = pessoas
    .filter((p) => p.papel === "coordenacao")
    .map((p) => ({ id: p.id, nome: p.nome }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const nomeDaPessoa = new Map(pessoas.map((p) => [p.id, p.nome]));

  const linhas: LinhaCliente[] = clientes.map((c) => {
    const completude = completudeDoDossie(dossies.get(c.id) ?? null);
    const coordenacao = coordenacaoPorCliente
      ? c.coordenacaoId
        ? [nomeDaPessoa.get(c.coordenacaoId) ?? "Pessoa sem acesso ativo"]
        : []
      : c.assessorId
        ? (coordenacaoDoAssessor.get(c.assessorId) ?? [])
        : [];
    return {
      id: c.id,
      slug: c.slug,
      nome: c.nome,
      iniciais: iniciais(c.nome),
      pacote: c.pacote?.replace(/\s*\+\s*Audiovisual/i, "") || null,
      pedeAtencao: c.pedeAtencao,
      status: c.status,
      assessorId: c.assessorId,
      assessor: c.assessorId ? (nomes.get(c.assessorId) ?? "Assessor") : null,
      coordenacaoId: c.coordenacaoId ?? null,
      coordenacao,
      dossie: { existe: dossies.has(c.id), ...completude },
      pts: c.exigenciaPts,
      criterios: c.exigenciaCriterios,
    };
  });

  const ativos = clientes.filter(contaNaBase).length;
  const completos = linhas.filter((l) => contaNaBase(l) && l.dossie.faltam.length === 0).length;
  const semClickUp = clientes.filter((c) => contaNaBase(c) && !c.clickupClienteOpcao).length;

  return (
    <Cena>
      <PaginaTopo
        titulo="Clientes"
        lede={`A central de controle: quem coordena e quem atende cada cliente, como está o dossiê e quanto ele pesa na carteira. ${ativos} ativos, ${completos} com o dossiê completo.`}
      >
        <div className="sub-row">
          <Link href="/clientes/novo" className="btn btn-primario">
            <Plus strokeWidth={1.8} aria-hidden="true" />
            Novo cliente
          </Link>
          <Link href="/clientes/clickup" className="btn btn-secundario">
            <Link2 strokeWidth={1.6} aria-hidden="true" />
            Vínculo com o ClickUp
            {semClickUp > 0 && <span className="contagem-btn">{semClickUp} sem vínculo</span>}
          </Link>
          <Link href="/clientes/whatsapp" className="btn btn-secundario">
            <MessageCircle strokeWidth={1.6} aria-hidden="true" />
            Grupos do WhatsApp
          </Link>
        </div>
      </PaginaTopo>
      {!coordenacaoPorCliente && coordenacaoDoAssessor.size === 0 && ctx.sessao.papel === "diretoria" && (
        <div className="aviso" style={{ marginTop: 28 }}>
          A coluna Coordenação aparece quando cada coordenadora tem os assessores dela marcados em Usuários.
        </div>
      )}
      <CentralClientes
        linhas={linhas}
        assessores={assessoresAtivos.map((a) => ({ id: a.id, nome: a.nome }))}
        coordenadoras={coordenadoras}
        coordenacaoPorCliente={coordenacaoPorCliente}
        podeTirarAssessor={ctx.sessao.papel === "diretoria"}
        statusInicial={statusDaTabela(status)}
        pendenciaInicial={pendenciaDaTabela(pendencia)}
      />
    </Cena>
  );
}
