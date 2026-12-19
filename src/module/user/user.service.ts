import { NotFoundException } from "../../common/exceptions/appException";
import type { IUserDocument } from "../../common/interface";
import { removeUploadedFile } from "../../common/middleware/upload.middleware";
import { userRepository } from "../../repository/user.repository";

export interface UploadImageParams {
  userId: string;
  image: string;
}

export class UserService {
  async uploadImage({
    userId,
    image,
  }: UploadImageParams): Promise<IUserDocument> {
    const current = await userRepository.findUserById({ userId });

    if (!current) {
      await removeUploadedFile(image);
      throw new NotFoundException("user:user_not_found");
    }

    let updated: IUserDocument | null;

    try {
      updated = await userRepository.updateImage({ userId, image });
    } catch (error) {
      await removeUploadedFile(image);
      throw error;
    }

    if (!updated) {
      await removeUploadedFile(image);
      throw new NotFoundException("user:user_not_found");
    }

    if (current.image && current.image !== image) {
      await removeUploadedFile(current.image);
    }

    return updated;
  }

  async removeImage(userId: string): Promise<IUserDocument> {
    const current = await userRepository.findUserById({ userId });

    if (!current) {
      throw new NotFoundException("user:user_not_found");
    }

    const updated = await userRepository.clearImage({ userId });

    if (!updated) {
      throw new NotFoundException("user:user_not_found");
    }

    if (current.image) {
      await removeUploadedFile(current.image);
    }

    return updated;
  }
}

export const userService = new UserService();
