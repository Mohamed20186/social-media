import type {
HydratedDocument,
Model,
ProjectionType,
QueryFilter,
QueryOptions,
UpdateQuery,
} from "mongoose";

export interface FindOneParams<T> {
filter?: QueryFilter<T>;
projection?: ProjectionType<T>;
options?: QueryOptions<T>;
}

export interface FindByIdParams<T> {
id: string;
projection?: ProjectionType<T>;
options?: QueryOptions<T>;
}

export interface UpdateByIdParams<T> {
id: string;
data: UpdateQuery<T>;
options?: QueryOptions<T>;
}

export interface UpdateOneParams<T> {
filter: QueryFilter<T>;
data: UpdateQuery<T>;
options?: QueryOptions<T>;
}


const createRepository = <T>(model: Model<T>) => {
const create = async (data: Partial<T>): Promise<HydratedDocument<T>> => {
return await model.create(data);
};

const findOne = async ({
filter = {},
projection,
options = {},
}: FindOneParams<T>): Promise<HydratedDocument<T> | null> => {
return await model.findOne(filter, projection, options);
};

const findById = async ({
id,
projection,
options = {},
}: FindByIdParams<T>): Promise<HydratedDocument<T> | null> => {
return await model.findById(id, projection, options);
};

const updateById = async ({
id,
data,
options = {},
}: UpdateByIdParams<T>): Promise<HydratedDocument<T> | null> => {
return await model.findByIdAndUpdate(id, data, {
returnDocument: "after",
runValidators: true,
...options,
});
};

const updateOne = async ({
filter,
data,
options = {},
}: UpdateOneParams<T>): Promise<HydratedDocument<T> | null> => {
return await model.findOneAndUpdate(filter, data, {
returnDocument: "after",
runValidators: true,
...options,
});
};

return { create, findOne, findById, updateById, updateOne };
};

export default createRepository;