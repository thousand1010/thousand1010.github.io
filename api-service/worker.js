import {createApiHandler} from './handler.js';
const handleRequest=createApiHandler();
export default {fetch:(request,env)=>handleRequest(request,env)};
