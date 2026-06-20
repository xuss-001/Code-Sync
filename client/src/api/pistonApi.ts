import axios, { AxiosInstance } from "axios"

const pistonBaseUrl = import.meta.env.VITE_PISTON_API_URL || "http://localhost:2000/api/v2"
const PISTON_TIMEOUT_MS = 30000

const instance: AxiosInstance = axios.create({
    baseURL: pistonBaseUrl,
    timeout: PISTON_TIMEOUT_MS,
    headers: {
        "Content-Type": "application/json",
    },
})

export default instance
