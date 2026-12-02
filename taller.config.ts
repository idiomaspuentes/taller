import type { TallerConfig } from "./src/config/types";
import fcr from "./processes/fcr.json";

/**
 * Taller's settings for one organization. To reuse this app for another team, change this file:
 * the name, the welcome text, and the workspaces (one per language/project team).
 * Nothing here is a secret.
 */
export const tallerConfig: TallerConfig = {
  brand: {
    name: { es: "Taller", pt: "Ateliê" },
    organization: "Idiomas Puentes",
    // "Id": the I and the d of Idiomas, and the first word of «Id y haced discípulos». The site title reads "Taller Id".
    short: "Id",
  },

  // Interface languages. The first visit follows the browser's language; people can switch on the welcome screen.
  // The Door43 repository (in each workspace's organization) where Taller keeps the plan, the subtareas and the
  // team settings. It is created on first sign-in if it does not exist.
  pmRepo: "taller",
  // A PRIVATE repository, in the same organization, with the photos of the people who work: the plan repository is
  // public, and faces are seen only by the teams. Coordinators and managers put them there from «Organización».
  photoRepo: "taller-equipo",
  // The Door43 account «Taller» that posts what the app says by itself (reminders, results of decisions, merges), so
  // that nobody seems to have said it. Its token lives only in the push Worker (`push-worker/README.md`).
  botLogin: "taller",

  uiLanguages: ["es", "pt"],
  defaultUiLanguage: "es",

  defaultServer: "production",

  // Each workspace is a separate space: its own organization, its own tasks, never mixed with another.
  // One workspace skips the choice on the welcome screen; several show a card for each.
  workspaces: [
    {
      id: "es",
      lang: "es-419",
      contentOrg: "es-419_gl",
      pmOrg: "es-419_gl",
      // The helps speak to the translator as «usted»: the editors point out what says «tú».
      helpsAddress: "usted",
      uiLanguage: "es",
      name: { es: "Español (América Latina)", pt: "Espanhol (América Latina)" },
      lexicons: {
        greek: [{ owner: "es-419_gl", repo: "es-419_ugl" }],
        hebrew: [{ owner: "es-419_gl", repo: "es-419_uhl" }],
        credit: {
          es: "Léxico adaptado de los diccionarios de las Sociedades Bíblicas Unidas (CC BY-SA 4.0).",
          pt: "Léxico adaptado dos dicionários das Sociedades Bíblicas Unidas (CC BY-SA 4.0).",
        },
      },
    },
    {
      id: "pt",
      lang: "pt-br",
      contentOrg: "pt-br_gl",
      pmOrg: "pt-br_gl",
      uiLanguage: "pt",
      name: { es: "Portugués (Brasil)", pt: "Português (Brasil)" },
      lexicons: {
        // There is no Greek lexicon in Portuguese yet: the Spanish one, until there is.
        greek: [{ owner: "es-419_gl", repo: "es-419_ugl" }],
        hebrew: [{ owner: "es-419_gl", repo: "pt-br_uhl" }],
        credit: {
          es: "Léxico adaptado de los diccionarios de las Sociedades Bíblicas Unidas (CC BY-SA 4.0).",
          pt: "Léxico adaptado dos dicionários das Sociedades Bíblicas Unidas (CC BY-SA 4.0).",
        },
      },
    },
  ],

  // The first word of each kind of branch the app keeps in a content repository (`borrador/jud/tpl`). A workspace may
  // give its own with `branchNames` inside it. Do not change them once a book has branches: see docs/CONFIGURACION.md.
  branchNames: { draft: "borrador", work: "trabajo", archive: "archivo", phase: "fase", validation: "validacion" },

  // Door43 sign-in (OAuth). One public application per Door43 server (in production it belongs to the es-419_gl
  // organization). A client ID is not a secret. A server with no entry here shows no button.
  oauth: {
    appName: "Taller", // as registered: Door43's consent screen shows this name, also in Portuguese
    clients: {
      "https://qa.door43.org": "3793dc63-8be8-4c39-8c36-c93b33256706",
      "https://git.door43.org": "7076eb9c-7e47-456f-9f08-00f6e3f3e046",
    },
    // These servers' applications register the published sites only: no local page offers the button there.
    publishedOnly: ["https://git.door43.org"],
    // Door43 accepts a return address only as registered, port included (measured on QA, 29 November 2026): each
    // development port is listed here and registered on QA. A local page counts only while developing.
    origins: [
      "https://taller.idiomaspuentes.org/",
      "https://taller-b2h.pages.dev/",
      "http://localhost:5175/",
      "http://localhost:5181/",
      "http://localhost:5182/",
      "http://localhost:5183/",
      "http://localhost:5184/",
      "http://localhost:5185/",
      "http://localhost:5186/",
      "http://localhost:5187/",
      "http://localhost:5188/",
      "http://localhost:5189/",
    ],
  },

  // The processes the team works with: templates (phases, tasks, steps), the tools the steps open and their words.
  // Each one is a JSON file; add or replace files here to work with another process. The engine has none of its own.
  processes: [fcr],

  // The first screen, per interface language.
  welcome: {
    es: {
      title: "Te damos la bienvenida",
      subtitle: "Aquí trabajamos juntos en el equipo FCR: cada tarea, cada revisión y cada decisión, en un solo lugar.",
      points: [
        "Te mostramos lo que te toca hoy, sin buscar en otros sitios.",
        "Revisa y decide con tu equipo, sin necesidad de reuniones.",
        "Te avisamos en el teléfono cuando alguien te necesita.",
      ],
      workspacePrompt: "¿Con qué equipo trabajas?",
      enter: "Entrar con Door43",
      trust: "Entras con tu cuenta de Door43. Solo pedimos los permisos necesarios para leer y guardar tus tareas, y tu contraseña no se guarda.",
    },
    pt: {
      title: "Boas-vindas",
      subtitle: "Aqui trabalhamos juntos na equipe FCR: cada tarefa, cada revisão e cada decisão, em um só lugar.",
      points: [
        "Mostramos o que cabe a você hoje, sem procurar em outros lugares.",
        "Revise e decida com sua equipe, sem precisar de reuniões.",
        "Avisamos no seu celular quando alguém precisar de você.",
      ],
      workspacePrompt: "Com qual equipe você trabalha?",
      enter: "Entrar com Door43",
      trust: "Você entra com sua conta do Door43. Pedimos só as permissões necessárias para ler e guardar suas tarefas, e sua senha não é guardada.",
    },
  },
};
