import i18next from 'i18next';

import enCommon from '../locales/en/common.json';
import enErrors from '../locales/en/errors.json';
import enValidation from '../locales/en/validation.json';
import enAuth from '../locales/en/auth.json';
import enUser from '../locales/en/user.json';
import enPost from '../locales/en/post.json';
import enComment from '../locales/en/comment.json';
import enFollow from '../locales/en/follow.json';
import enNotification from '../locales/en/notification.json';
import enMessage from '../locales/en/message.json';
import enUpload from '../locales/en/upload.json';
import enStory from '../locales/en/story.json';

import arCommon from '../locales/ar/common.json';
import arErrors from '../locales/ar/errors.json';
import arValidation from '../locales/ar/validation.json';
import arAuth from '../locales/ar/auth.json';
import arUser from '../locales/ar/user.json';
import arPost from '../locales/ar/post.json';
import arComment from '../locales/ar/comment.json';
import arFollow from '../locales/ar/follow.json';
import arNotification from '../locales/ar/notification.json';
import arMessage from '../locales/ar/message.json';
import arUpload from '../locales/ar/upload.json';
import arStory from '../locales/ar/story.json';

const resources = {
    en: {
        common: enCommon,
        errors: enErrors,
        validation: enValidation,
        auth: enAuth,
        user: enUser,
        post: enPost,
        comment: enComment,
        follow: enFollow,
        notification: enNotification,
        message: enMessage,
        upload: enUpload,
        story: enStory
    },
    ar: {
        common: arCommon,
        errors: arErrors,
        validation: arValidation,
        auth: arAuth,
        user: arUser,
        post: arPost,
        comment: arComment,
        follow: arFollow,
        notification: arNotification,
        message: arMessage,
        upload: arUpload,
        story: arStory
    }
}


i18next.init({
    resources,
    lng: 'en',
    fallbackLng: 'en',
    supportedLngs: ['en', 'ar'],
    defaultNS: 'common',
    ns: [
        'common', 'errors', 'validation', 'auth', 'user', 'post',
        'comment', 'follow', 'notification', 'message', 'upload', 'story',
    ],
    interpolation: { escapeValue: false },
})

export default i18next;
