FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY PillPal.Api/PillPal.Api.csproj PillPal.Api/
RUN dotnet restore PillPal.Api/PillPal.Api.csproj
COPY PillPal.Api/ PillPal.Api/
RUN dotnet publish PillPal.Api/PillPal.Api.csproj -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app/publish .
ENV ASPNETCORE_ENVIRONMENT=Production
EXPOSE 8080
ENTRYPOINT ["sh", "-c", "ASPNETCORE_URLS=http://0.0.0.0:${PORT:-8080} exec dotnet PillPal.Api.dll"]
