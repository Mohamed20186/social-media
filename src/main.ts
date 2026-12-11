import { PORT } from "./config/config.service";
import app from "./server";
import "./config/config.service"; 
import dbConnection from "./database/connection";

const runServer = async ()=>{
 await dbConnection()
 app.listen(PORT,()=>{
    console.info(`Server running on port :: ${PORT}`)
})

}


runServer()
