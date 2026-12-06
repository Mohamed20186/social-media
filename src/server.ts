import  express from "express";
import type { NextFunction, Request, Response }  from "express";
const app : express.Application = express()

app.use(express.json())

app.get("/health",(req:Request,res:Response,next:NextFunction)=>{
   res.status(200).json({
     status : 200 ,
     success : "true",
     message : " welcom to social-media API"
   })
})


export default app