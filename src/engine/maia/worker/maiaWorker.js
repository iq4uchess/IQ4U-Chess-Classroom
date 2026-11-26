import { installMaiaWorker } from "./maiaWorkerCore.js";

installMaiaWorker({
  loadModules: async ({ ortModuleUrl, maiaModuleUrl }) => {
    const [ort, maiaModule] = await Promise.all([import(ortModuleUrl), import(maiaModuleUrl)]);
    return { ort, createMaia: maiaModule.createMaia };
  },
});
