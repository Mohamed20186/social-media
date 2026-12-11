import { z } from "zod";
import { signupSchema } from "../authentication/authentication.validation";

export type signUpDTO = z.infer<ReturnType<typeof signupSchema>>;