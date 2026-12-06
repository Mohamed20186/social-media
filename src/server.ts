import  express  from "express";

const app : express.Application = express()

app.use(express.json())

app.get("/health",(req,res,next)=>{
   res.status(200).json({
     status : 200 ,
     success : "true",
     message : " welcom to social-media API"
   })
})


export default app