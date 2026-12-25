import agentRouter from "./agent";
import linkRouter from "./link";
import voiceRouter from "./voice";
import { Router, type IRouter } from "express";
import healthRouter from "./health";
import settingsRouter from "./settings";

const router: IRouter = Router();

router.use(healthRouter);
router.use(settingsRouter);
router.use(voiceRouter);
router.use(agentRouter);
router.use(linkRouter);

export default router;
