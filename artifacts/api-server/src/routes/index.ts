import voiceRouter from "./voice";
import { Router, type IRouter } from "express";
import healthRouter from "./health";
import settingsRouter from "./settings";

const router: IRouter = Router();

router.use(healthRouter);
router.use(settingsRouter);
router.use(voiceRouter);

export default router;
