import { getAuth } from "@clerk/express";
import type { NextFunction, Request, Response } from "express";

export type AuthedRequest = Request & { userId: string };

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const auth = getAuth(req);
  const userId = auth?.userId;
  if (!userId) {
    res.status(401).json({
      model: "",
      zip: "",
      points: [],
      message: "로그인이 필요합니다. 설정 탭에서 로그인하세요.",
    });
    return;
  }
  (req as AuthedRequest).userId = userId;
  next();
}
