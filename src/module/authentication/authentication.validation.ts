import { email, z } from "zod";
import { Translator } from "../../common/utils/general.fields";
import generalFields from "../../common/utils/general.fields";


export const loginBodySchema = (t : Translator)=>{
    return z.strictObject({
        email : generalFields(t).email,
        password : generalFields(t).password
    })
}