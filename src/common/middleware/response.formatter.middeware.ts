import type { NextFunction, Request, Response } from "express";

export const responseFormatterMiddeware = (handler:Function)=> {
    return async(req: Request, res: Response, next: NextFunction)=>{
      let data = await handler(req,res,next)
      res.status(data?.status || 200).json({
         message : data?.message || "done",
         data : data?.data || {}
      })
    }
}
    
