/**
 * The lines of a conversation that the app builds itself (decision cards, votes, closings, verse conflicts, the
 * summaries of system comments) are written in Spanish by the domain, and the event `summary` is stored in the
 * Door43 comment as such. To show them in another interface language we translate the known sentences when they
 * are displayed, as `templateNames.ts` does for the factory names: nothing stored changes, and what a person
 * wrote is never passed through here (only text the app generated).
 */
import type { UiLanguage } from "../config";
import glossary from "../i18n/locales/glossary.pt.json";
import { processName, say } from "./noticeText";
import { PROBLEM_KEY } from "./unitProblemKeys";

/** Options of an alignment decision; the card may add « (2) ✓» after them. */
const LABELS: [string, string][] = Object.entries(glossary.threadOptions);

/** How an alignment decision ended; it ends a longer line. */
const CLOSINGS: [string, string][] = Object.entries(glossary.threadClosings);

/** The whole string, as it is. */
const EXACT: [string, string][] = Object.entries(glossary.thread);

const OWNER = "(la versión de (.+?)|la otra versión)";

/** A whole sentence with parts to carry over, tried in order; the first that matches wins. */
const SENTENCES: [RegExp, (m: RegExpExecArray) => string][] = [
  // The card that opens a decision goes on after its title («… NEH 1:1. Digan aquí si están de acuerdo, antes del …»):
  // what follows is read with the phrases, or it stayed in Spanish.
  [/^Objeción de (@\S+) en (.+)$/, (m) => `Objeção de ${m[1]} em ${phrased(m[2] ?? "")}`],
  [/^Propuesta de (@\S+) para cambiar el texto de (.+)$/, (m) => `Proposta de ${m[1]} para mudar o texto de ${phrased(m[2] ?? "")}`],
  [/^Propuesta de (@\S+) para (.+)$/, (m) => `Proposta de ${m[1]} para ${phrased(m[2] ?? "")}`],
  // A later version names its author last («…, de @ana»); the lazy login stops before the card's tail («. Digan …»),
  // so a login with a dot in it («@a.b») still comes through whole.
  [/^Versión (\d+) de la propuesta para (\S+ \d+:\d+), de (@\S+?)((?:\. .*)?)$/s, (m) => `Versão ${m[1]} da proposta para ${m[2]}, de ${m[3]}${phrased(m[4] ?? "")}`],
  [/^Lo que dice (@\S+)$/, (m) => `O que diz ${m[1]}`],
  [/^Retirar el voto en contra de (@\S+)$/, (m) => `Retirar o voto contra de ${m[1]}`],
  [/^¿Por qué lo retira(?:s)?\? Por ejemplo, (@\S+) no está disponible$/, (m) => `Por que você o retira? Por exemplo, ${m[1]} não está disponível`],
  [/^El voto en contra de (@\S+) dejará de contar, y se le avisará\. (?:Hazlo|Hágalo) solo si no está para retirarlo\.$/, (m) => `O voto contra de ${m[1]} deixará de contar, e a pessoa será avisada. Faça isso só se ela não estiver para retirá-lo.`],
  [/^(@\S+) retiró el voto en contra de (@\S+)\. «(.*)»$/s, (m) => `${m[1]} retirou o voto contra de ${m[2]}. «${m[3]}»`],
  [/^Versión de (.+)$/, (m) => `Versão de ${m[1]}`],
  [/^Dejar la de (.+)$/, (m) => `Manter a de ${m[1]}`],
  [/^Usar la de (.+)$/, (m) => `Usar a de ${m[1]}`],
  [/^No se pudieron leer los votos: (.+)$/s, (m) => `Não foi possível ler os votos: ${m[1]}`],
  [/^Es (?:suya|tuya): ya cuenta a favor\. Van (\d+) de (\d+) votos para aceptarla\.$/, (m) => `É sua: já conta a favor. São ${m[1]} de ${m[2]} votos para aceitá-la.`],
  [/^Solo (.+) o un gestor puede decidir\.$/, (m) => `Somente ${(m[1] ?? "").replace(/ o /g, " ou ")} ou um gestor pode decidir.`],
  [/^El versículo (.+?) cambió después del conflicto\. Ábrelo en el editor\.$/, (m) => `O versículo ${m[1]} mudou depois do conflito. Abra-o no editor.`],
  [/^La otra versión de (.+?) ya no está donde se guardó\. Ábrelo en el editor\.$/, (m) => `A outra versão de ${m[1]} não está mais onde foi salva. Abra-a no editor.`],
  [/^El versículo (.+?) tiene notas o formato que no se pueden copiar solos\. Ábrelo en el editor\.$/, (m) => `O versículo ${m[1]} tem notas ou formatação que não podem ser copiadas sozinhas. Abra-o no editor.`],
  [/^Elegir (.+?) cambiaría otros versículos\. No se escribió nada\.$/, (m) => `Escolher ${m[1]} mudaria outros versículos. Nada foi escrito.`],
  [/^El versículo (.+?) también lo escribió (.+?)\. Quedó (?:su|tu) versión\.$/, (m) => `O versículo ${m[1]} também foi escrito por ${m[2]}. Ficou a sua versão.`],
  [/^El versículo (.+?) ya tenía la versión de (.+?) y quedó esa\.$/, (m) => `O versículo ${m[1]} já tinha a versão de ${m[2]} e ficou essa.`],
  [/^(.+?) cerró (.+?) y su versión reemplazó la (?:suya|tuya)\.$/, (m) => `${m[1]} fechou ${m[2]} e a versão ${(m[1] ?? "").startsWith("@") ? "dessa pessoa" : "da outra subtarefa"} substituiu a sua.`],
  [/^(.+?) cerró (.+?) con otra versión; quedó la (?:suya|tuya)\.$/, (m) => `${m[1]} fechou ${m[2]} com outra versão; ficou a sua.`],
  [/^En (.+?) quedó (?:su|tu) versión\.$/, (m) => `Em ${m[1]} ficou a sua versão.`],
  [new RegExp(`^En (.+?) quedó ${OWNER}\\.$`), (m) => `Em ${m[1]} ficou ${m[3] ? `a versão de ${m[3]}` : "a outra versão"}.`],
  [new RegExp(`^Resuelto por (.+?): en (.+?) quedó ${OWNER}\\.$`), (m) => `Resolvido por ${m[1]}: em ${m[2]} ficou ${m[4] ? `a versão de ${m[4]}` : "a outra versão"}.`],
  [new RegExp(`^Resuelto por (.+?): quedó ${OWNER}$`), (m) => `Resolvido por ${m[1]}: ficou ${m[3] ? `a versão de ${m[3]}` : "a outra versão"}`],
  [/^(@\S+): Resuelto por /, (m) => `${m[1]}: Resolvido por `],
  [/^¿Volver a (.+?) en (.+?)\? Se guarda en el borrador grupal\.$/, (m) => `Voltar para ${(m[1] ?? "").replace("la versión de", "a versão de").replace("la otra versión", "a outra versão")} em ${m[2]}? Será salvo no rascunho do grupo.`],
  [/^Versículos (.+) guardados en el borrador grupal$/, (m) => `Versículos ${m[1]} salvos no rascunho do grupo`],
  [/^Versículos (.+) ya estaban en el borrador grupal$/, (m) => `Versículos ${m[1]} já estavam no rascunho do grupo`],
  // What the Taller account says when a subtarea is delivered (`systemComment.ts`).
  [/^Filas de (#\d+) puestas en el borrador grupal una por una$/, (m) => `Linhas de ${m[1]} colocadas no rascunho do grupo uma a uma`],
  [/^La unidad (.+?) todavía no pasó a validación: hay algo que corregir antes\.(\n[\s\S]*)?$/, (m) => `A unidade ${m[1]} ainda não passou para a validação: há algo a corrigir antes.${unitProblemsPt(m[2] ?? "")}`],
  [
    /^((?:@\S+ )*)(.+?) de (.+?) va en (\d+) de (\d+)\. Conviene empezar ya el libro siguiente, para que el equipo lo encuentre listo al terminar este\.$/,
    (m) => `${m[1]}${processName(m[2] ?? "", "pt")} de ${m[3]} está em ${m[4]} de ${m[5]}. Convém começar já o livro seguinte, para que a equipe o encontre pronto ao terminar este.`,
  ],
  [/^Aprobado: (.+)$/, (m) => `Aprovado: ${m[1]}`],
  [/^Comentario resuelto: (.+)$/s, (m) => `Comentário resolvido: ${m[1]}`],
  [/^Comentario reabierto: (.+)$/s, (m) => `Comentário reaberto: ${m[1]}`],
  [/^En el glosario: (.+)$/s, (m) => `No glossário: ${m[1]}`],
  [/^(\d+) veces$/, (m) => `${m[1]} vezes`],
  [/^Hay decisiones de versículo sin resolver en (.+)\. Resuélvelas primero\.$/, (m) => `Há decisões de versículo sem resolver em ${m[1]}. Resolva-as primeiro.`],
  [/^No se pudo leer el rango de versículos de (#\d+) \((.+)\)\. Corrige el título de la subtarea\.$/, (m) => `Não foi possível ler o intervalo de versículos de ${m[1]} (${m[2]}). Corrija o título da subtarefa.`],
  [/^(.*?): el texto cambió desde que confirmaste la revisión\. Vuelve a pulsar «Pasar al borrador principal» para ver qué versículos se reemplazan\. No se cambió el borrador principal\.$/, (m) => `${m[1]}: o texto mudou desde que você confirmou a revisão. Toque de novo em «Passar ao rascunho principal» para ver quais versículos são substituídos. O rascunho principal não foi alterado.`],
  [/^El borrador grupal no tiene texto en (.+)\. No se cambió el borrador principal\.$/, (m) => `O rascunho do grupo não tem texto em ${m[1]}. O rascunho principal não foi alterado.`],
  [/^(.+?) no reemplaza ningún versículo con otro texto: solo completa los vacíos del borrador principal\. Esto no publica una versión\.$/, (m) => `${m[1] === "Esta revisión" ? "Esta revisão" : m[1]} não substitui nenhum versículo por outro texto: só completa os vazios do rascunho principal. Isto não publica uma versão.`],
  [/^(.+?) reemplaza en el borrador principal (el versículo|los versículos) (.+) con el texto de la revisión\. Los versículos fuera de esta revisión no cambian\. Esto no publica una versión\.$/s, (m) => `${m[1] === "Esta revisión" ? "Esta revisão" : m[1]} substitui no rascunho principal ${m[2] === "el versículo" ? "o versículo" : "os versículos"} ${m[3]} pelo texto da revisão. Os versículos fora desta revisão não mudam. Isto não publica uma versão.`],
  [/^(.*?): (ese versículo tiene|esos versículos tienen) un texto distinto en el borrador grupal y en el borrador principal\. Resuélvelo primero; no se cambió el borrador principal\.$/, (m) => `${m[1]}: ${m[2] === "ese versículo tiene" ? "esse versículo tem" : "esses versículos têm"} um texto diferente no rascunho do grupo e no rascunho principal. Resolva primeiro; o rascunho principal não foi alterado.`],
  [/^No hay repositorio configurado para «(.+)»\.$/, (m) => `Não há repositório configurado para «${m[1]}».`],
  [/^No se encontró el borrador grupal de esta tarea en (\S+)\. No se cambió nada\.$/, (m) => `O rascunho do grupo desta tarefa não foi encontrado em ${m[1]}. Nada foi alterado.`],
  [/^El borrador principal no tiene «(.+)»\. No se cambió nada\.$/, (m) => `O rascunho principal não tem «${m[1]}». Nada foi alterado.`],
  [/^Listo: (.+?) ya está en el borrador principal(?: \((.+) ya estaba\))?\.(?: La revisión reemplazó (.+)\.)?$/s, (m) => `Pronto: ${m[1]} já está no rascunho principal${m[2] ? ` (${m[2]} já estava)` : ""}.${m[3] ? ` A revisão substituiu ${m[3]}.` : ""}`],
  [/^(.+) todavía no está en el borrador principal\.$/, (m) => `${m[1]} ainda não está no rascunho principal.`],
  [/^Elige al menos una fase para «(.+)»\.$/, (m) => `Escolha pelo menos uma fase para «${m[1]}».`],
  [/^Una fase elegida para «(.+)» ya no existe\. Revisa las fases de esta versión\.$/, (m) => `Uma fase escolhida para «${m[1]}» não existe mais. Revise as fases desta versão.`],
  [/^«(.+)» todavía no tiene tareas\.$/, (m) => `«${m[1]}» ainda não tem tarefas.`],
  [/^«(.+?)» no está lista\. (.+?): (.+)$/s, (m) => `«${m[1]}» não está pronta. ${m[2]}: ${m[3]}`],
  [/^La versión «(.+)» ya existe\. No se publicó otra\.$/, (m) => `A versão «${m[1]}» já existe. Nenhuma outra foi publicada.`],
  [/^Versión «(.+)» publicada \(en parte ya existía\)\.$/, (m) => `Versão «${m[1]}» publicada (em parte já existia).`],
  [/^Versión «(.+)» publicada\.$/, (m) => `Versão «${m[1]}» publicada.`],
  [/^Revisión creada: (.+)\.$/, (m) => `Revisão criada: ${m[1]}.`],
  [/^Revisiones creadas: (.+)\.$/, (m) => `Revisões criadas: ${m[1]}.`],
  [/^Esta revisión ya existe \((.+?)\); no se creó otra\.(?: Se cambió la persona asignada en (.+)\.)?$/, (m) => `Esta revisão já existe (${m[1]}); nenhuma outra foi criada.${m[2] ? ` A pessoa atribuída foi trocada em ${m[2]}.` : ""}`],
  [/^No se encontró el borrador principal de (\S+)\. No se publicó nada\.$/, (m) => `O rascunho principal de ${m[1]} não foi encontrado. Nada foi publicado.`],
  [/^Mientras confirmabas se publicó otra versión hoy\. No se publicó «(.+)»; cierra y vuelve a publicar para ver el nombre nuevo\.$/, (m) => `Enquanto você confirmava, outra versão foi publicada hoje. «${m[1]}» não foi publicada; feche e publique de novo para ver o novo nome.`],

];

/** Parts inside longer text (votes, consensus, closings, confirmations), replaced wherever they appear. */
const MONTHS_PT: Record<string, string> = {
  enero: "janeiro", febrero: "fevereiro", marzo: "março", abril: "abril", mayo: "maio", junio: "junho",
  julio: "julho", agosto: "agosto", septiembre: "setembro", octubre: "outubro", noviembre: "novembro", diciembre: "dezembro",
};

const PHRASES: [RegExp, string][] = [
  // How votes, agreements, closings and reminders are said since 12 November; the older wordings follow.
  [/ no están de acuerdo con la propuesta/g, " não concordam com a proposta"],
  [/ no está de acuerdo con la propuesta/g, " não concorda com a proposta"],
  [/ están de acuerdo con la propuesta/g, " concordam com a proposta"],
  [/ está de acuerdo con la propuesta/g, " concorda com a proposta"],
  [/ piensan que hay que cambiar la alineación/g, " acham que é preciso mudar o alinhamento"],
  [/ piensa que hay que cambiar la alineación/g, " acha que é preciso mudar o alinhamento"],
  [/ piensan que la alineación debe quedar como está/g, " acham que o alinhamento deve ficar como está"],
  [/ piensa que la alineación debe quedar como está/g, " acha que o alinhamento deve ficar como está"],
  [/(@\S+) y (@\S+)/g, "$1 e $2"],
  [/ Falta que una persona habilitada del equipo lo confirme para cerrar la decisión\./g, " Falta uma pessoa habilitada da equipe confirmar para encerrar a decisão."],
  [/Se aceptó la propuesta de (@\S+): el texto de (.+?) ya está cambiado\./g, "A proposta de $1 foi aceita: o texto de $2 já foi alterado."],
  [/Se aceptó la propuesta de (@\S+): la alineación de (.+?) ya está cambiada\./g, "A proposta de $1 foi aceita: o alinhamento de $2 já foi alterado."],
  [/No se aceptó la propuesta de (@\S+); (.+?) queda como estaba\./g, "A proposta de $1 não foi aceita; $2 fica como estava."],
  [/Se aceptó la objeción de (@\S+): hay que ajustar la alineación de (.+?)\./g, "A objeção de $1 foi aceita: é preciso ajustar o alinhamento de $2."],
  [/No se aceptó la objeción de (@\S+); la alineación de (.+?) queda como está\./g, "A objeção de $1 não foi aceita; o alinhamento de $2 fica como está."],
  [/(\S+ \d+:\d+) cambió mientras se decidía, así que la propuesta de (@\S+) ya no aplica\./g, "$1 mudou enquanto se decidia, então a proposta de $2 já não se aplica."],
  [/Lo confirmó (@\S+) por el equipo\./g, "$1 confirmou pela equipe."],
  [/Lo decidió (@\S+), que coordina\./g, "Decidido por $1, que coordena."],
  [/, por favor ajústenla\./g, ", por favor ajustem."],
  [/, por favor ajústala\./g, ", por favor ajuste."],
  [/: ya pasó el plazo para opinar sobre /g, ": já passou o prazo para opinar sobre "],
  [/: mañana vence el plazo para opinar sobre /g, ": amanhã vence o prazo para opinar sobre "],
  [/: falta su voto sobre /g, ": falta o seu voto sobre "],
  [/: falta tu voto sobre /g, ": falta o seu voto sobre "],
  [/\bla propuesta de (@?\S+) sobre /g, "a proposta de $1 sobre "],
  [/\bla objeción de (@?\S+) sobre /g, "a objeção de $1 sobre "],
  [/ Ahora, si nadie está en contra, basta con que una persona además de quien la propuso esté de acuerdo\./g, " Agora, se ninguém for contra, basta que uma pessoa além de quem a propôs concorde."],
  [/ Ahora, si nadie está en contra, basta con que (\d+) personas además de quien la propuso estén de acuerdo\./g, " Agora, se ninguém for contra, basta que $1 pessoas além de quem a propôs concordem."],
  [/ Si quieren opinar, todavía pueden\./g, " Se quiserem opinar, ainda podem."],
  [/ Ahora, si nadie está en contra, basta con que una persona que no la propuso ni alineó el versículo esté de acuerdo\./g, " Agora, se ninguém for contra, basta que uma pessoa que não a propôs nem alinhou o versículo concorde."],
  [/ Ahora, si nadie está en contra, basta con que (\d+) personas que no la propusieron ni alinearon el versículo estén de acuerdo\./g, " Agora, se ninguém for contra, basta que $1 pessoas que não a propuseram nem alinharam o versículo concordem."],
  // Posted before 2 December 2026, with the verb in plural for one person.
  [/ Ahora, si nadie está en contra, basta con que una persona que no la propusieron ni alinearon el versículo esté de acuerdo\./g, " Agora, se ninguém for contra, basta que uma pessoa que não a propôs nem alinhou o versículo concorde."],
  [/ Ahora la decide quien coordina el equipo\./g, " Agora quem coordena a equipe decide."],
  [/ Si quieres opinar, todavía puedes\./g, " Se quiser opinar, ainda pode."],
  [/\. Falta su voto\./g, ". Falta o seu voto."],
  [/\. Falta tu voto\./g, ". Falta o seu voto."],
  // Cards opened before 2 December 2026 said it as «usted»; they are still read.
  [/ Diga aquí si está de acuerdo, antes del /g, " Diga aqui se concorda, antes de "],
  [/ Digan aquí si están de acuerdo, antes del /g, " Digam aqui se concordam, antes de "],
  [/ Se decide antes del /g, " Decide-se antes de "],
  [/ de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\./g, " de MONTH:$1."],
  [/(@\S+) votó: /g, "$1 votou: "],
  [/Hay consenso: /g, "Há consenso: "],
  [/: falta que una persona lo confirme para cerrar la decisión\./g, ": falta uma pessoa confirmar para encerrar a decisão."],
  [/Decidido por el equipo; (@\S+) confirmó el consenso\./g, "Decidido pela equipe; $1 confirmou o consenso."],
  [/Decidido por (@\S+), quien coordina\./g, "Decidido por $1, quem coordena."],
  [/ por favor ajústenla\./g, " por favor ajustem."],
  [/Hay consenso en «/g, "Há consenso em «"],
  [/: nadie\b/g, ": ninguém"],
  [/ Se aplicará la alineación propuesta\./g, " O alinhamento proposto será aplicado."],
  [/ Se aplicará el texto propuesto\./g, " O texto proposto será aplicado."],
  [/ Se le pedirá a quien alineó que la ajuste\./g, " Será pedido a quem alinhou que o ajuste."],
  [/¿Confirmas? que el equipo está de acuerdo y se cierra\?/g, "Você confirma que a equipe está de acordo e que a decisão se encerra?"],
  [/Pasó el plazo sin consenso\. Vas a decidir (aceptar|rechazar|cambiarla|mantenerla) en nombre del equipo\./g, "O prazo passou sem consenso. Você vai decidir $1 em nome da equipe."],
];

const STEP_PT: Record<string, string> = glossary.threadSteps;
const PLACE_PT: Record<string, string> = glossary.threadPlaces;
const stepPt = (step: string) => STEP_PT[step] ?? step;
const placePt = (place: string | undefined) => (place ? ` ${PLACE_PT[place] ?? `em ${place}`}` : "");
const DETAIL = "Detalle técnico: ";
const detailPt = (text: string) => text.replace(DETAIL, "Detalhe técnico: ");
const PLACE_RE = "(?: en (el archivo del trabajo|el borrador principal|tu borrador|el borrador grupal))?";
const HTTP_RE = "( \\(HTTP \\d+\\))?";
const repoErr = (body: string) => new RegExp(`^${body}$`, "s");

/** Messages of `explainRepoFileError` and the helpers it frames: the sentence around the technical detail. */
const REPO_SENTENCES: [RegExp, (m: RegExpExecArray) => string][] = [
  [repoErr(`Sin permiso para acceder a (\\S+?)${HTTP_RE}\\. Inicia sesión con una cuenta que pueda editar ese repositorio\\.`), (m) => `Sem permissão para acessar ${m[1]}${m[2] ?? ""}. Entre com uma conta que possa editar esse repositório.`],
  [repoErr(`No existe el repositorio (\\S+?)${HTTP_RE}\\. Crea el repo de TPL o TPS en esa organización, o reintenta si tu sesión puede crearlo\\.`), (m) => `O repositório ${m[1]} não existe${m[2] ?? ""}. Crie o repositório de TPL ou TPS nessa organização, ou tente de novo se a sua sessão puder criá-lo.`],
  [repoErr(`Falló el repositorio (\\S+?)${HTTP_RE}: (.*)`), (m) => `Falhou o repositório ${m[1]}${m[2] ?? ""}: ${m[3]}`],
  [repoErr(`El borrador principal de (\\S+?) no existe o está vacío${HTTP_RE}\\. (.*)`), (m) => `O rascunho principal de ${m[1]} não existe ou está vazio${m[2] ?? ""}. ${detailPt(m[3]!)}`],
  [repoErr(`No se pudo crear o leer el (.+?) en (\\S+?)${HTTP_RE}\\. (.*)`), (m) => `Não foi possível criar ou ler o ${stepPt(m[1]!)} em ${m[2]}${m[3] ?? ""}. ${detailPt(m[4]!)}`],
  [repoErr(`No se pudo (copiar|crear) «(.+?)» en (\\S+?)${PLACE_RE}${HTTP_RE}\\. (.*)`), (m) => `Não foi possível ${m[1] === "copiar" ? "copiar" : "criar"} «${m[2]}» em ${m[3]}${placePt(m[4])}${m[5] ?? ""}. ${detailPt(m[6]!)}`],
  [repoErr(`No se pudo crear tu borrador de esta subtarea en (\\S+?)${HTTP_RE}\\. (.*)`), (m) => `Não foi possível criar o seu rascunho desta subtarefa em ${m[1]}${m[2] ?? ""}. ${detailPt(m[3]!)}`],
  [repoErr(`Sin permiso para cerrar la revisión de esta subtarea en (\\S+?)${HTTP_RE}\\.`), (m) => `Sem permissão para fechar a revisão desta subtarefa em ${m[1]}${m[2] ?? ""}.`],
  [repoErr(`No se pudo cerrar la revisión anterior de esta subtarea en (\\S+?)${HTTP_RE}\\. (.*)`), (m) => `Não foi possível fechar a revisão anterior desta subtarefa em ${m[1]}${m[2] ?? ""}. ${detailPt(m[3]!)}`],
  [repoErr(`Sin permiso para borrar tu borrador en (\\S+?)${HTTP_RE}\\.`), (m) => `Sem permissão para apagar o seu rascunho em ${m[1]}${m[2] ?? ""}.`],
  [repoErr(`No se pudo borrar tu borrador en (\\S+?)${HTTP_RE}\\. (.*)`), (m) => `Não foi possível apagar o seu rascunho em ${m[1]}${m[2] ?? ""}. ${detailPt(m[3]!)}`],
  [repoErr(`Falló (.+?) en (\\S+?)${HTTP_RE}: (.*)`), (m) => `Falhou ${stepPt(m[1]!)} em ${m[2]}${m[3] ?? ""}: ${detailPt(m[4]!)}`],
  [repoErr(`Sin permiso para escribir en (\\S+?)${HTTP_RE}\\. Inicia sesión con una cuenta que pueda editar ese repositorio\\.`), (m) => `Sem permissão para escrever em ${m[1]}${m[2] ?? ""}. Entre com uma conta que possa editar esse repositório.`],
  [repoErr(`No se pudo crear «(.+?)» en (\\S+?)${PLACE_RE}${HTTP_RE}\\. El archivo no existía; Door43 rechazó el alta \\(revisa el repositorio o tu permiso\\)\\.`), (m) => `Não foi possível criar «${m[1]}» em ${m[2]}${placePt(m[3])}${m[4] ?? ""}. O arquivo não existia; o Door43 recusou a criação (verifique o repositório ou a sua permissão).`],
  [repoErr(`No se encontró «(.+?)» en (\\S+?)${PLACE_RE}${HTTP_RE}\\.`), (m) => `«${m[1]}» não foi encontrado em ${m[2]}${placePt(m[3])}${m[4] ?? ""}.`],
  [/^No se pudo guardar: el texto cambió en Door43 desde que lo abrió\. Lo que escribió sigue en este dispositivo: salga de la tarea, vuelva a entrar y se guardará\.$/, () => "Não foi possível salvar: o texto mudou no Door43 desde que você o abriu. O que você escreveu continua neste dispositivo: saia da tarefa, entre de novo e será salvo."],
  [repoErr(`No se pudo guardar «(.+?)» en (\\S+?)${PLACE_RE}${HTTP_RE}: (.*)`), (m) => `Não foi possível salvar «${m[1]}» em ${m[2]}${placePt(m[3])}${m[4] ?? ""}: ${m[5]}`],
  [/^El repositorio (\S+) no existe\.$/, (m) => `O repositório ${m[1]} não existe.`],
  [/^Sin permiso para acceder a (\S+)\.$/, (m) => `Sem permissão para acessar ${m[1]}.`],
  [/^Sin permiso para crear (\S+)\.$/, (m) => `Sem permissão para criar ${m[1]}.`],
  [/^No se pudo crear el repositorio (\S+?)( \(HTTP \d+\))?\.$/, (m) => `Não foi possível criar o repositório ${m[1]}${m[2] ?? ""}.`],
  [/^Falta el borrador «(.+)»; no se puede crear el archivo ahí\.$/, (m) => `Falta o rascunho «${m[1]}»; não é possível criar o arquivo ali.`],
  [/^No hay repo configurado para «(.+?)»\. Añade resourceRepos\.(\S+) en config\.json(?: \(p\. ej\. "(.+)"\))?\.$/, (m) => `Não há repositório configurado para «${m[1]}». Adicione resourceRepos.${m[2]} em config.json${m[3] ? ` (p. ex. "${m[3]}")` : ""}.`],
  [/^«(.+?)» no es una ayuda \(notas, preguntas, palabras o academia\)\.$/, (m) => `«${m[1]}» não é um auxílio (notas, perguntas, palavras ou academia).`],
  [/^«(.+)» parece de producción\. Usa una org de prueba o confirma escritura insegura\.$/, (m) => `«${m[1]}» parece ser de produção. Use uma org de teste ou confirme a escrita insegura.`],
];

/** The known phrases and the month, in a part of a sentence. */
/** The lines of a unit not yet validated («- TPL: faltan versículos: 1:3», a task's name) in Portuguese. */
function unitProblemsPt(lines: string): string {
  let out = lines;
  for (const key of Object.values(PROBLEM_KEY)) out = out.split(say("es", key)).join(say("pt", key));
  return out
    .split("\n")
    .map((line) => (line.startsWith("- ") ? line : processName(line, "pt")))
    .join("\n");
}

function phrased(text: string): string {
  let out = text;
  for (const [re, pt] of PHRASES) out = out.replace(re, pt);
  return out.replace(/MONTH:(\p{L}+)/gu, (_, month: string) => MONTHS_PT[month] ?? month);
}

function lookup(text: string): string | undefined {
  const hit = EXACT_MAP.get(text);
  if (hit) return hit;
  for (const [re, fn] of SENTENCES) {
    const m = re.exec(text);
    if (m) return fn(m);
  }
  for (const [re, fn] of REPO_SENTENCES) {
    const m = re.exec(text);
    if (m) return fn(m);
  }
  return undefined;
}

const EXACT_MAP = new Map([...LABELS, ...CLOSINGS, ...EXACT]);

export function localizeThread(text: string, language: UiLanguage): string {
  if (language !== "pt" || !text) return text;
  const whole = lookup(text);
  if (whole) return whole;
  let out = text;
  for (const [es, pt] of LABELS) if (out.includes(es)) out = out.split(es).join(pt);
  out = phrased(out);
  for (const [es, pt] of CLOSINGS) if (out.includes(es)) out = out.split(es).join(pt);
  return out;
}

