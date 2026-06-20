import axios, { AxiosInstance } from "axios"

const pollinationsBaseUrl = "https://text.pollinations.ai"
const DEFAULT_TIMEOUT_MS = 60000

const instance: AxiosInstance = axios.create({
    baseURL: pollinationsBaseUrl,
    timeout: DEFAULT_TIMEOUT_MS,
    headers: {
        "Content-Type": "application/json",
    },
})

export default instance
