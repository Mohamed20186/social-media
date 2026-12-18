import type { IUser, IUserDocument } from "../common/interface";
import { User } from "../database";
import createRepository from "./base.repository";

const userRepository = createRepository<IUser>(User);

export type CreateUserData = Pick<
  IUser,
  "firstName" | "lastName" | "username" | "email" | "password"
> &
  Partial<Pick<IUser, "phone" | "gender" | "role" | "preferredLanguage">>;

export interface FindUserByEmailParams {
  email: string;
  withPassword?: boolean;
}
export interface UserIdParams {
  userId: string;
}
export interface FindUserByIdParams extends UserIdParams {
  withPassword?: boolean;
}
export interface UpdatePasswordParams extends UserIdParams {
  // Plain text: the user model's findOneAndUpdate hook hashes it.
  password: string;
}
const createUser = async (data: CreateUserData): Promise<IUserDocument> => {
  return await userRepository.create(data);
};

const findUserByEmail = async ({
  email,
  withPassword = false,
}: FindUserByEmailParams): Promise<IUserDocument | null> => {
  return await userRepository.findOne({
    filter: { email: email.trim().toLowerCase() },
    ...(withPassword ? { options: { select: "+password" } } : {}),
  });
};

const findUserByPhone = async (
  phone: string,
): Promise<IUserDocument | null> => {
  return await userRepository.findOne({ filter: { phone: phone.trim() } });
};

const findUserById = async ({
  userId,
  withPassword = false,
}: FindUserByIdParams): Promise<IUserDocument | null> => {
  return await userRepository.findById({
    id: userId,
    ...(withPassword ? { options: { select: "+password" } } : {}),
  });
};


const updatePassword = async ({
  userId,
  password,
}: UpdatePasswordParams): Promise<IUserDocument | null> => {
  return await userRepository.updateById({
    id: userId,
    data: { $set: { password }, $inc: { tokenVersion: 1 } },
  });
};

const incrementTokenVersion = async ({
  userId,
}: UserIdParams): Promise<IUserDocument | null> => {
  return await userRepository.updateById({
    id: userId,
    data: { $inc: { tokenVersion: 1 } },
  });
};

const markEmailVerified = async ({
  userId,
}: UserIdParams): Promise<IUserDocument | null> => {
  return await userRepository.updateById({
    id: userId,
    data: { $set: { isVerified: true } },
  });
};

export const authenticationRepository = {
  createUser,
  findUserByEmail,
  findUserByPhone,
  findUserById,
  updatePassword,
  incrementTokenVersion,
  markEmailVerified,
};