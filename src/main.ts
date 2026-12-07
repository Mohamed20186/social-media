import app from "./server";
 

const runServer =()=>{

 app.listen(3000,()=>{
    console.info("Server running on port :: 3000")
})

}


runServer()
