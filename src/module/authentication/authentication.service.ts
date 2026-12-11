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
  const { confirmPassword, phone, gender, ...rest } = data;

  const user = await this.userModel.create({
    ...rest,
    ...(phone ? { phone } : {}),
    ...(gender !== undefined ? { gender } : {}),
  });

  console.log(user);
}

}




export const authenticationService = new AuthenticationService();