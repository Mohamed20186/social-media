import type { IUser, IUserDocument } from "../common/interface";
import { User } from "../database";
import createRepository from "./base.repository";

const userRepositoryBase = createRepository<IUser>(User);

export interface UserIdParams {
  userId: string;
}

export interface UpdateImageParams extends UserIdParams {
  image: string;
}

const findUserById = async ({
  userId,
}: UserIdParams): Promise<IUserDocument | null> => {
  return await userRepositoryBase.findById({ id: userId });
};

const updateImage = async ({
  userId,
  image,
}: UpdateImageParams): Promise<IUserDocument | null> => {
  return await userRepositoryBase.updateById({
    id: userId,
    data: { $set: { image } },
  });
};

const clearImage = async ({
  userId,
}: UserIdParams): Promise<IUserDocument | null> => {
  return await userRepositoryBase.updateById({
    id: userId,
    data: { $unset: { image: "" } },
  });
};

export const userRepository = {
  findUserById,
  updateImage,
  clearImage,
};
