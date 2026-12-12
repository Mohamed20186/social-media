import { z } from "zod";
import { signupSchema } from "../authentication/authentication.validation";

export type signupDTO = z.infer<ReturnType<typeof signupSchema>>;