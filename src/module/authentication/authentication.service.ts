import type { SignupBody } from "./authentication.validation";
import { Model } from "mongoose";
import { IUser } from "../../common/interface/user.interface";
import { User } from "../../database";

export class AuthenticationService {
    userModel : Model<IUser>
    constructor() {
       this.userModel = User  
    }
   async sginup(data: SignupBody) {
  const user = await this.userModel.create(data);
  console.log(user);
}

}




export const authenticationService = new AuthenticationService();