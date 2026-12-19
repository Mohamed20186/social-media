import { z } from "zod";
import { generalFields, type Translator } from "../../common/utils";

export const uploadedImageSchema = (t: Translator) => {
  const fields = generalFields(t);

  return fields.file.loose().extend({
    filename: z.string(),
    path: z.string(),
  });
};

export const uploadImageSchema = (t: Translator) =>
  z.object({
    file: uploadedImageSchema(t),
  });

export type UploadImageBody = z.infer<ReturnType<typeof uploadImageSchema>>;
