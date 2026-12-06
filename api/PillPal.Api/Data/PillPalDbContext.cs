using Microsoft.EntityFrameworkCore;
using PillPal.Api.Models;

namespace PillPal.Api.Data;

public sealed class PillPalDbContext : DbContext
{
    public PillPalDbContext(DbContextOptions<PillPalDbContext> options) : base(options) { }

    public DbSet<User> Users => Set<User>();
    public DbSet<ExternalLogin> ExternalLogins => Set<ExternalLogin>();
    public DbSet<EmailVerificationToken> EmailVerificationTokens => Set<EmailVerificationToken>();
    public DbSet<PasswordResetToken> PasswordResetTokens => Set<PasswordResetToken>();
    public DbSet<Person> Persons => Set<Person>();
    public DbSet<CareCircle> CareCircles => Set<CareCircle>();
    public DbSet<CareCircleMember> CareCircleMembers => Set<CareCircleMember>();
    public DbSet<ConsentRecord> ConsentRecords => Set<ConsentRecord>();
    public DbSet<Prescription> Prescriptions => Set<Prescription>();
    public DbSet<Medication> Medications => Set<Medication>();
    public DbSet<DoseEvent> DoseEvents => Set<DoseEvent>();
    public DbSet<RefillRecord> RefillRecords => Set<RefillRecord>();
    public DbSet<AppointmentOrTest> AppointmentsAndTests => Set<AppointmentOrTest>();
    public DbSet<NotificationEvent> NotificationEvents => Set<NotificationEvent>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<VitalReading> VitalReadings => Set<VitalReading>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<User>()
            .HasIndex(u => u.Email)
            .IsUnique();

        modelBuilder.Entity<ExternalLogin>()
            .HasIndex(e => new { e.Provider, e.ProviderSubject })
            .IsUnique();

        modelBuilder.Entity<EmailVerificationToken>()
            .HasIndex(t => t.TokenHash)
            .IsUnique();

        modelBuilder.Entity<PasswordResetToken>()
            .HasIndex(t => t.TokenHash)
            .IsUnique();

        modelBuilder.Entity<CareCircle>()
            .HasIndex(c => c.PatientId)
            .IsUnique();

        modelBuilder.Entity<CareCircleMember>()
            .HasIndex(m => new { m.CareCircleId, m.UserId })
            .IsUnique();

        modelBuilder.Entity<Person>()
            .HasOne(p => p.CareCircle)
            .WithOne(c => c.Patient)
            .HasForeignKey<CareCircle>(c => c.PatientId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}
