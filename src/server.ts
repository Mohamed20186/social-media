import  express from "express";
import type { NextFunction, Request, Response }  from "express";
import * as routers from "./module/index";
import { AppException, errorHandlerMiddleware } from "./common";

const app : express.Application = express()
app.use(express.json())

app.get("/health",(req:Request,res:Response,next:NextFunction)=>{
   throw new AppException("not found",500,{})
   res.status(200).json({
     status : 200 ,
     success : "true",
     message : " welcom to social-media API"
   })
})

app.use("/auth",routers.authenticationRouter)

app.use(errorHandlerMiddleware)
export default app