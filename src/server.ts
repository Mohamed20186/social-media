import  express from "express";
import type { NextFunction, Request, Response }  from "express";
import { resolve } from "node:path";
import * as routers from "./module/index";
import { AppException, errorHandlerMiddleware } from "./common";
import i18next from "./config/i18n";
import i18nextMiddleware  from "i18next-http-middleware";
import { languageMiddleware } from "./common/middleware/language.middleware";
import { ORIGIN, UPLOAD_DIR } from "./config";

 
const app : express.Application = express()

app.use((req: Request, res: Response, next: NextFunction) => {
  const requestOrigin = req.headers.origin;
  const isLocalDevOrigin =
    typeof requestOrigin === "string" &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(requestOrigin);

  if (
    requestOrigin &&
    (ORIGIN.includes(requestOrigin) ||
      (process.env.NODE_ENV !== "production" && isLocalDevOrigin))
  ) {
    res.setHeader("Access-Control-Allow-Origin", requestOrigin);
    res.setHeader("Vary", "Origin");
    res.setHeader(
      "Access-Control-Allow-Methods",
      "GET,POST,PATCH,PUT,DELETE,OPTIONS",
    );
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type,Authorization,Accept-Language",
    );
  }

  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }

  next();
});

app.use(express.json())
app.use(languageMiddleware)

app.use(express.static(resolve(process.cwd(), "public")))

app.use(
  "/uploads",
  (req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    next();
  },
  express.static(UPLOAD_DIR),
)

app.get("/health",(req:Request,res:Response,next:NextFunction)=>{
   throw new AppException("errors:not_found",500,{})
   res.status(200).json({
     status : 200 ,
     success : "true",
     message : " welcom to social-media API"
   })
})

app.use("/auth",routers.authenticationRouter)
app.use("/user",routers.userRouter)
app.use("/post",routers.postRouter)
app.use("/notification",routers.notificationRouter)
app.use("/reaction",routers.reactionRouter)
app.use("/comment",routers.commentRouter)
app.use("/story",routers.storyRouter)

app.use(errorHandlerMiddleware)
export default app
